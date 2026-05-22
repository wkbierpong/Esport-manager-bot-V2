require("dotenv").config();

function readList(name, fallback = "") {
  return (process.env[name] || fallback)
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function readBoolean(name, fallback) {
  const value = process.env[name];
  if (value == null || value === "") return fallback;
  return !["false", "0", "nee", "no"].includes(value.toLowerCase());
}

module.exports = {
  discordToken: process.env.DISCORD_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID,
  allowedRoleIds: readList("ALLOWED_ROLE_IDS"),
  allowedRoleNames: readList("ALLOWED_ROLE_NAMES", "admin,admins,beheerder,co-leider").map((name) =>
    name.toLowerCase()
  ),
  controlChannelId: process.env.CONTROL_CHANNEL_ID,
  enableControlChannelText: readBoolean("ENABLE_CONTROL_CHANNEL_TEXT", true),
  timezone: process.env.TIMEZONE || "Europe/Amsterdam",
  defaultReminderMinutes: readList("DEFAULT_REMINDER_MINUTES", "1440,60,15")
    .map((value) => Number.parseInt(value, 10))
    .filter((value) => Number.isFinite(value) && value > 0),
  tournamentCategoryFormats: {
    DL: process.env.TOURNAMENT_CATEGORY_FORMAT_DL || "DL [Tournament]🏆",
    DLx: process.env.TOURNAMENT_CATEGORY_FORMAT_DLX || "DL x [Tournament]🏆"
  },
  tournamentInfoChannelFormat: process.env.TOURNAMENT_INFO_CHANNEL_FORMAT || "📜・[Short]-informatie",
  tournamentPlanningChannelFormat: process.env.TOURNAMENT_PLANNING_CHANNEL_FORMAT || "📅・[Short]-planning",
  createTournamentPlanningChannel: readBoolean("CREATE_TOURNAMENT_PLANNING_CHANNEL", false),
  matchChannelFormat: process.env.MATCH_CHANNEL_FORMAT || "[StatusEmoji]・[TeamSlug]-vs-[Opponent]-[Round]",
  registerCommandsOnStart: readBoolean("REGISTER_COMMANDS_ON_START", true),
  databaseUrl: process.env.DATABASE_URL,
  pgSsl: readBoolean("PGSSL", false),
  stateFile: process.env.STATE_FILE || "./data/esport-bot-state.json"
};
