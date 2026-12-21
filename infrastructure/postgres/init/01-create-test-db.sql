-- Runs once, on the first start of an empty Postgres volume.
-- Creates the database used by backend integration/e2e tests next to the main one.
CREATE DATABASE my_app_test;
