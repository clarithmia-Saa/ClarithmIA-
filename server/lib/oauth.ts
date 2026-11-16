import { optionalEnv } from './env.ts';
import { AppError, badRequest, configError } from './errors.ts';
import { encryptIntegrationSecret, decryptIntegrationSecret } from './integration-crypto.ts';
import { createIntegration, getIntegration, updateIntegration, type IntegrationProvider } from './integrations.ts';
import type { Logger } from './logger.ts';
const providers = ['x','instagram','facebook','tiktok','youtube','linkedin'] as const;
type Provider = typeof providers[number];
const enc = new TextEncoder();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const b64 = (a:Uint8Array) => { let s=''; for(const b of a)s+=String.fromCharCode(b); return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/g,''); };
async function hash(s:string){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))].map(x=>x.toString(16).padStart(2,'0')).join('')}
function cfg(p:Provider){
 const n=p.toUpperCase(), id=optionalEnv(n+'_CLIENT_ID'), secret=optionalEnv(n+'_CLIENT_SECRET'), auth=optionalEnv(n+'_OAUTH_AUTHORIZE_URL'), token=optionalEnv(n+'_OAUTH_TOKEN_URL'), scopes=optionalEnv(n+'_OAUTH_SCOPES')||'', base=optionalEnv('OAUTH_REDIRECT_BASE_URL');
 if(!id||!auth||!token||!base)throw configError(n+'_CLIENT_ID, '+n+'_OAUTH_AUTHORIZE_URL, '+n+'_OAUTH_TOKEN_URL, OAUTH_REDIRECT_BASE_URL');
 const a=new URL(auth),t=new URL(token),b=new URL(base); if(a.protocol!=='https:'||t.protocol!=='https:'||b.protocol!=='https:')throw configError('OAuth endpoints must use HTTPS');
 return {id,secret,auth:a,token:t,scopes,redirect:new URL('/api/integrations/oauth/callback',b).toString()};
}
function store(){const url=optionalEnv('SUPABASE_URL')?.replace(/\/+$/,'');const key=optionalEnv('SUPABASE_SERVICE_ROLE_KEY');if(!url)throw configError('SUPABASE_URL');if(!key)throw configError('SUPABASE_SERVICE_ROLE_KEY');return {url,key}}
async function status(org:string,id:string,value:'connected'|'error'){const s=store();const r=await fetch(s.url+'/rest/v1/organization_integrations?id=eq.'+id+'&organization_id=eq.'+encodeURIComponent(org),{method:'PATCH',headers:{apikey:s.key,authorization:'Bearer '+s.key,'content-type':'application/json',prefer:'return=minimal'},body:JSON.stringify({status:value,updated_at:new Date().toISOString()})});if(!r.ok)throw new AppError(503,'INTEGRATION_STATUS_UPDATE_FAILED','Integration status could not be saved.',{retryable:true})}
async function upsertSource(org:string,provider:Provider,displayName:string,integrationId:string) {
 const s=store(), platform=provider;
 const response=await fetch(s.url+'/rest/v1/sources?on_conflict=platform,organization_id',{
  method:'POST',
  headers:{apikey:s.key,authorization:'Bearer '+s.key,'content-type':'application/json',prefer:'resolution=merge-duplicates,return=minimal'},
  body:JSON.stringify([{id:org+'-'+platform,platform,organization_id:org,status:'operational',connected:true,display_name:displayName,config_metadata:{integrationId,authMethod:'oauth2',connectedAt:new Date().toISOString()},updated_at:new Date().toISOString()}])
 });
 if(!response.ok)throw new AppError(503,'OAUTH_SOURCE_UPSERT_FAILED','Connected provider source could not be registered.',{retryable:true});
}
async function consume(state:string,p:Provider){
 const s=store(),r=await fetch(s.url+'/rest/v1/rpc/consume_integration_oauth_state',{method:'POST',headers:{apikey:s.key,authorization:'Bearer '+s.key,'content-type':'application/json'},body:JSON.stringify({p_state_hash:await hash(state),p_provider:p})});
 if(!r.ok)throw new AppError(503,'OAUTH_STATE_LOOKUP_FAILED','OAuth state could not be verified.',{retryable:true});
 const rows=await r.json() as Array<{organization_id:string;integration_id:string;provider:Provider;code_verifier_ciphertext:string;key_version:number;redirect_uri:string}>;
 if(!Array.isArray(rows)||rows.length!==1)throw new AppError(400,'OAUTH_STATE_INVALID','OAuth state is invalid, expired, or already used.',{retryable:false});return rows[0]!;
}
export async function beginOAuth(i:{organizationId:string;role:string;provider:unknown;displayName:unknown;externalAccountId?:unknown;log:Logger}){
 if(i.role!=='admin'&&i.role!=='editor')throw new AppError(403,'INSUFFICIENT_ROLE','Only admins and editors can connect providers.',{retryable:false});
 if(typeof i.provider!=='string'||!(providers as readonly string[]).includes(i.provider))throw badRequest('OAUTH_PROVIDER_UNSUPPORTED','Provider is not available for OAuth.');
 if(typeof i.displayName!=='string'||!i.displayName.trim()||i.displayName.trim().length>100)throw badRequest('INVALID_DISPLAY_NAME','Display name must contain 1 to 100 characters.');
 const p=i.provider as Provider,c=cfg(p),id=crypto.randomUUID(),state=b64(crypto.getRandomValues(new Uint8Array(32))),verifier=b64(crypto.getRandomValues(new Uint8Array(32))),challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 await createIntegration({id,organizationId:i.organizationId,provider:p as IntegrationProvider,displayName:i.displayName.trim(),externalAccountId:typeof i.externalAccountId==='string'?i.externalAccountId.trim().slice(0,200)||null:null,config:{auth_method:'oauth2',oauth_scopes_requested:c.scopes.split(/[ ,]+/).filter(Boolean)}});
 const s=store(),secret=await encryptIntegrationSecret(verifier,{organizationId:i.organizationId,integrationId:id,secretType:'oauth_verifier'});
 const saved=await fetch(s.url+'/rest/v1/integration_oauth_states',{method:'POST',headers:{apikey:s.key,authorization:'Bearer '+s.key,'content-type':'application/json',prefer:'return=minimal'},body:JSON.stringify({organization_id:i.organizationId,integration_id:id,provider:p,state_hash:await hash(state),code_verifier_ciphertext:secret.ciphertext,key_version:secret.keyVersion,redirect_uri:c.redirect,expires_at:new Date(Date.now()+600000).toISOString()})});
 if(!saved.ok){await fetch(s.url+'/rest/v1/organization_integrations?id=eq.'+id+'&organization_id=eq.'+encodeURIComponent(i.organizationId),{method:'DELETE',headers:{apikey:s.key,authorization:'Bearer '+s.key}}).catch(()=>{});throw new AppError(503,'OAUTH_STATE_STORE_FAILED','OAuth authorization could not be initialized.',{retryable:true})}
 const target=new URL(c.auth);target.searchParams.set('response_type','code');target.searchParams.set('client_id',c.id);target.searchParams.set('redirect_uri',c.redirect);target.searchParams.set('state',state);target.searchParams.set('code_challenge',challenge);target.searchParams.set('code_challenge_method','S256');if(c.scopes.trim())target.searchParams.set('scope',c.scopes.trim());
 return {integrationId:id,authorizationUrl:target.toString(),expiresIn:600};
}
export async function completeOAuth(url:URL){
 const p=url.searchParams.get('provider');if(!p||!(providers as readonly string[]).includes(p))throw badRequest('OAUTH_PROVIDER_UNSUPPORTED','OAuth callback provider is invalid.');
 const stateValue=url.searchParams.get('state')||'';if(!stateValue||stateValue.length>256)throw badRequest('OAUTH_STATE_INVALID','OAuth state is missing or invalid.');
 const saved=await consume(stateValue,p as Provider);
 if(url.searchParams.has('error')){await status(saved.organization_id,saved.integration_id,'error');throw new AppError(400,'OAUTH_PROVIDER_DENIED','Provider did not authorize this connection.',{retryable:false})}
 const code=url.searchParams.get('code')||'';if(!code||code.length>4096||!uuid.test(saved.integration_id))throw badRequest('OAUTH_CODE_INVALID','OAuth code is missing or invalid.');
 const c=cfg(p as Provider);if(saved.redirect_uri!==c.redirect)throw new AppError(400,'OAUTH_REDIRECT_MISMATCH','OAuth redirect URI does not match.',{retryable:false});
 const verifier=await decryptIntegrationSecret(saved.code_verifier_ciphertext,saved.key_version,{organizationId:saved.organization_id,integrationId:saved.integration_id,secretType:'oauth_verifier'});
 const form=new URLSearchParams({grant_type:'authorization_code',code,redirect_uri:saved.redirect_uri,client_id:c.id,code_verifier:verifier});if(c.secret)form.set('client_secret',c.secret);
 const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),10000);let response:Response;
 try{response=await fetch(c.token,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',accept:'application/json'},body:form,signal:ac.signal})}catch{await status(saved.organization_id,saved.integration_id,'error');throw new AppError(503,'OAUTH_TOKEN_EXCHANGE_FAILED','OAuth token exchange failed or timed out.',{retryable:true})}finally{clearTimeout(timer)}
 if(!response.ok){await status(saved.organization_id,saved.integration_id,'error');throw new AppError(502,'OAUTH_TOKEN_EXCHANGE_FAILED','Provider rejected the OAuth token exchange.',{retryable:false})}
 const raw=await response.text();if(raw.length>65536)throw new AppError(502,'OAUTH_RESPONSE_INVALID','Provider response is too large.',{retryable:false});
 let tokens:Record<string,unknown>;try{tokens=JSON.parse(raw) as Record<string,unknown>}catch{throw new AppError(502,'OAUTH_RESPONSE_INVALID','Provider returned invalid JSON.',{retryable:false})}
 if(typeof tokens.access_token!=='string'||!tokens.access_token||tokens.access_token.length>16384)throw new AppError(502,'OAUTH_TOKEN_INVALID','Provider did not return a valid access token.',{retryable:false});
 const secrets:Record<string,string>={access_token:tokens.access_token};if(typeof tokens.refresh_token==='string'&&tokens.refresh_token)secrets.refresh_token=tokens.refresh_token;
 const current=await getIntegration(saved.organization_id,saved.integration_id);if(!current)throw new AppError(404,'INTEGRATION_NOT_FOUND','Integration no longer exists.',{retryable:false});
 const exp=typeof tokens.expires_in==='number'&&Number.isFinite(tokens.expires_in)&&tokens.expires_in>0?Math.min(tokens.expires_in,31536000):null;
 await updateIntegration(saved.organization_id,saved.integration_id,{config:{...current.config,auth_method:'oauth2',token_type:typeof tokens.token_type==='string'?tokens.token_type.slice(0,40):'Bearer',token_expires_at:exp?new Date(Date.now()+exp*1000).toISOString():null,scopes_granted:typeof tokens.scope==='string'?tokens.scope.split(/[ ,]+/).filter(Boolean).slice(0,100):[]},secrets});
 await status(saved.organization_id,saved.integration_id,'connected');await upsertSource(saved.organization_id,p,p.toUpperCase(),saved.integration_id);return {connected:true,integrationId:saved.integration_id,provider:p};
}
