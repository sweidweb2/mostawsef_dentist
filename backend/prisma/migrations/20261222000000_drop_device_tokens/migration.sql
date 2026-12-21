-- Expo push tokens were a mobile-app leftover; the offline desktop app never sends push notifications.
-- DropTable (also drops its foreign key and indexes)
DROP TABLE "device_tokens";

-- DropEnum
DROP TYPE "DevicePlatform";
