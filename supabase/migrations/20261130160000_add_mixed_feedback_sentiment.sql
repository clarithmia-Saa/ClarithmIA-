-- Add an explicit mixed sentiment class without conflating it with urgency.
-- Existing positive/neutral/negative rows remain unchanged.
alter table public.feedback
  drop constraint if exists feedback_sentiment_label_check;

alter table public.feedback
  add constraint feedback_sentiment_label_check
  check (sentiment_label in ('positive', 'neutral', 'negative', 'mixed'));

comment on column public.feedback.sentiment_label is
  'Sentiment polarity: positive, neutral, negative or mixed. Operational urgency is stored separately in urgency_level.';
