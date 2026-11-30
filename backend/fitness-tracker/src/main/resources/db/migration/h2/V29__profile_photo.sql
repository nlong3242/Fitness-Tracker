-- As postgresql/V29 (a profile photo per account), with varbinary for bytea.
create table profile_photo (
    user_id bigint not null,
    image varbinary(1000000) not null,
    version bigint not null,
    primary key (user_id),
    constraint fk_profile_photo_user foreign key (user_id) references app_user
);
