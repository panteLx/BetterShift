ALTER TABLE `announcements` ADD `calendar_id` text REFERENCES calendars(id) ON DELETE CASCADE;--> statement-breakpoint
CREATE INDEX `announcements_calendarId_idx` ON `announcements` (`calendar_id`);