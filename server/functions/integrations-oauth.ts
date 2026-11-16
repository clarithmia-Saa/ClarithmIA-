import { requireSourcesAuth } from '../lib/auth.ts';
import { badRequest } from '../lib/errors.ts';
import { createHandler } from '../lib/http.ts';
import { beginOAuth, completeOAuth } from '../lib/oauth.ts';
async function readBody(req:Request):Promise<Record<string,unknown>>{let v:unknown;try{v=await req.json()}catch{throw badRequest('INVALID_JSON','Request body must be valid JSON.')}if(!v||typeof v!=='object'||Array.isArray(v))throw badRequest('INVALID_BODY','Request body must be a JSON object.');return v as Record<string,unknown>}
export const start=createHandler({name:'integrations.oauth.start',methods:['POST'],auth:'none',cors:true,async handle({req,log}){const identity=await requireSourcesAuth(req);const data=await readBody(req);return {status:201,body:await beginOAuth({organizationId:identity.orgId,role:identity.role,provider:data.provider,displayName:data.displayName,externalAccountId:data.externalAccountId,log})}}});
export const callback=createHandler({name:'integrations.oauth.callback',methods:['GET'],auth:'none',cors:false,async handle({url}){const result=await completeOAuth(url);return {body:{...result,message:'Provider account connected. You may return to ClarithmIA.'}}}});
