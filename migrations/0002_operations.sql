ALTER TABLE events ADD COLUMN owner TEXT NOT NULL DEFAULT '';
ALTER TABLE events ADD COLUMN location TEXT NOT NULL DEFAULT '';
ALTER TABLE contact_messages ADD COLUMN venue TEXT NOT NULL DEFAULT '';
CREATE INDEX contact_date ON contact_messages(created_at);
CREATE INDEX subscription_class_lookup ON subscription_classes(class_id,subscription_id);
CREATE INDEX subscription_venue_lookup ON subscription_venues(venue_id,subscription_id);
CREATE INDEX subscription_topic_lookup ON subscription_topics(topic,subscription_id);
CREATE TABLE request_limits (key TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL);
CREATE INDEX request_limits_bucket ON request_limits(bucket);
