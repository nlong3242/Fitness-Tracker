-- A profile photo (Settings), one per account at most. The server keeps
-- only its own re-encoded copy: a 256 × 256 JPEG with nothing else in it
-- (no location or camera data), a few tens of KB. version changes on every
-- new photo; it's the ETag the app checks before downloading it again.
-- h2/V29 is the same, with varbinary for bytea. Deleted with the account
-- (AccountService). The primary key leads with user_id, so the foreign
-- key needs no index of its own (V27).
create table profile_photo (
    user_id bigint not null,
    image bytea not null,
    version bigint not null,
    primary key (user_id),
    constraint fk_profile_photo_user foreign key (user_id) references app_user
);
