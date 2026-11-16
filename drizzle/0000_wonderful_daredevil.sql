CREATE TABLE `followed_shows` (
	`user_id` text NOT NULL,
	`show_id` integer NOT NULL,
	`added_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `show_id`)
);
--> statement-breakpoint
CREATE TABLE `show_cache` (
	`show_id` integer PRIMARY KEY NOT NULL,
	`data` text NOT NULL,
	`checked_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `viewers` (
	`user_id` text PRIMARY KEY NOT NULL,
	`initialized_at` text NOT NULL
);
