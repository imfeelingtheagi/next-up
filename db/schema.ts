import { sqliteTable, text, integer, primaryKey } from 'drizzle-orm/sqlite-core';
export const viewers = sqliteTable('viewers', {
  userId: text('user_id').primaryKey(), initializedAt: text('initialized_at').notNull(),
});
export const followedShows = sqliteTable('followed_shows', {
  userId: text('user_id').notNull(), showId: integer('show_id').notNull(), addedAt: text('added_at').notNull(),
}, t => [primaryKey({ columns: [t.userId, t.showId] })]);
export const showCache = sqliteTable('show_cache', {
  showId: integer('show_id').primaryKey(), data: text('data').notNull(), checkedAt: text('checked_at').notNull(),
});
