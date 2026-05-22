const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  ModalBuilder,
  Partials,
  PermissionsBitField,
  TextInputBuilder,
  TextInputStyle
} = require("discord.js");

const config = require("./config");
const { registerCommands } = require("./register-commands");
const { StateStore } = require("./storage");

const STATUS = {
  NEEDS_SCHEDULE: "needs_schedule",
  SCHEDULED: "scheduled",
  PLAYED: "played",
  ARCHIVED: "archived"
};

const STATUS_EMOJI = {
  [STATUS.NEEDS_SCHEDULE]: "📅",
  [STATUS.SCHEDULED]: "⏳",
  [STATUS.PLAYED]: "✅",
  [STATUS.ARCHIVED]: "📦"
};

const STATUS_LABEL = {
  [STATUS.NEEDS_SCHEDULE]: "Moet gepland worden",
  [STATUS.SCHEDULED]: "Gepland",
  [STATUS.PLAYED]: "Gespeeld",
  [STATUS.ARCHIVED]: "Gearchiveerd"
};

const SLOT_EMOJIS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];
const CANNOT_EMOJI = "❌";
const pendingActions = new Map();
let store;

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeTeam(team) {
  const value = String(team || "").trim().toLowerCase();
  if (value === "dlx") return "DLx";
  if (value === "dl") return "DL";
  return null;
}

function slugify(value, fallback = "item") {
  const slug = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || fallback;
}

function shortCode(value) {
  const words = String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  if (!words?.length) return "info";
  if (words.length === 1) return words[0].slice(0, 4);
  return words.map((word) => word[0]).join("").slice(0, 5);
}

function applyNameTemplate(template, values) {
  return String(template || "")
    .replaceAll("[Team]", values.teamKey || "")
    .replaceAll("[TeamSlug]", values.teamSlug || "")
    .replaceAll("[Tournament]", values.tournamentName || "")
    .replaceAll("[Short]", values.short || "")
    .replaceAll("[StatusEmoji]", values.statusEmoji || "")
    .replaceAll("[Opponent]", values.opponentSlug || "")
    .replaceAll("[Round]", values.roundSlug || "")
    .replace(/\s+/g, " ")
    .trim();
}

function applyChannelNameTemplate(template, values, fallback) {
  return applyNameTemplate(template, values)
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 95) || fallback;
}

function parseList(value) {
  return String(value || "")
    .split(/\r?\n|,|;/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseReminderMinutes(value) {
  const parsed = parseList(value)
    .map((item) => Number.parseInt(item, 10))
    .filter((item) => Number.isFinite(item) && item > 0);
  return parsed.length ? parsed : config.defaultReminderMinutes;
}

function formatReminderMinutes(minutes) {
  if (minutes >= 1440 && minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} dag${days === 1 ? "" : "en"}`;
  }
  if (minutes >= 60 && minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} uur`;
  }
  return `${minutes} minuten`;
}

function ensureGuildData(guildId) {
  return store.getGuild(guildId);
}

function getTeam(guildData, teamKey) {
  return guildData.teams[teamKey];
}

function requireTeam(guildData, teamKey) {
  const team = getTeam(guildData, teamKey);
  if (!team) {
    throw new Error(`${teamKey} is nog niet ingesteld. Gebruik eerst /setup-team.`);
  }
  return team;
}

function findTournament(guildData, teamKey, input) {
  const query = String(input || "").trim().toLowerCase();
  return Object.values(guildData.tournaments).find(
    (tournament) =>
      tournament.teamKey === teamKey &&
      !tournament.archivedAt &&
      (tournament.id.toLowerCase() === query || tournament.name.toLowerCase() === query)
  );
}

function findTournamentLoose(guildData, teamKey, input) {
  const query = String(input || "").trim().toLowerCase();
  return Object.values(guildData.tournaments).find(
    (tournament) =>
      tournament.teamKey === teamKey &&
      !tournament.archivedAt &&
      (tournament.id.toLowerCase() === query ||
        tournament.name.toLowerCase() === query ||
        tournament.name.toLowerCase().includes(query))
  );
}

function findLatestAvailabilityCheck(guildData, teamKey) {
  return Object.values(guildData.availabilityChecks)
    .filter((check) => check.teamKey === teamKey)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];
}

function isAllowed(member) {
  if (!member) return false;

  const hasPermission = (permission) => {
    if (!member.permissions) return false;
    if (typeof member.permissions.has === "function") {
      return member.permissions.has(permission);
    }
    try {
      return new PermissionsBitField(BigInt(member.permissions)).has(permission);
    } catch {
      return false;
    }
  };

  const roleIds = (() => {
    if (!member.roles) return [];
    if (Array.isArray(member.roles)) return member.roles;
    if (member.roles.cache) return [...member.roles.cache.keys()];
    if (typeof member.roles.valueOf === "function") {
      const value = member.roles.valueOf();
      if (Array.isArray(value)) return value;
    }
    return [];
  })();

  const roleNames = (() => {
    if (!member.roles?.cache) return [];
    return [...member.roles.cache.values()].map((role) => role.name.toLowerCase());
  })();

  if (hasPermission(PermissionsBitField.Flags.Administrator)) return true;

  if (config.allowedRoleIds.length) {
    return config.allowedRoleIds.some((roleId) => roleIds.includes(roleId));
  }

  if (config.allowedRoleNames.length) {
    return roleNames.some((roleName) => config.allowedRoleNames.includes(roleName));
  }

  return hasPermission(PermissionsBitField.Flags.ManageGuild);
}

function teamMention(team) {
  return team?.roleId ? `<@&${team.roleId}>` : "";
}

function channelMention(channelId) {
  return channelId ? `<#${channelId}>` : "niet ingesteld";
}

function userLabel(userId, fallback) {
  return userId ? `<@${userId}>` : fallback || "onbekend";
}

function buildMatchChannelName(match) {
  return applyChannelNameTemplate(
    config.matchChannelFormat,
    {
      statusEmoji: STATUS_EMOJI[match.status] || STATUS_EMOJI[STATUS.NEEDS_SCHEDULE],
      teamKey: match.teamKey,
      teamSlug: slugify(match.teamKey, "team"),
      opponentSlug: slugify(match.opponent, "tegenstander"),
      roundSlug: slugify(match.round, "ronde")
    },
    `${STATUS_EMOJI[match.status] || STATUS_EMOJI[STATUS.NEEDS_SCHEDULE]}-${slugify(match.teamKey)}-vs-${slugify(
      match.opponent,
      "tegenstander"
    )}-${slugify(match.round, "ronde")}`
  );
}

function buildTournamentCategoryName(teamKey, name, archived = false) {
  const format = config.tournamentCategoryFormats[teamKey] || "[Team] [Tournament]🏆";
  const categoryName = applyNameTemplate(format, {
    teamKey,
    teamSlug: slugify(teamKey, "team"),
    tournamentName: name,
    short: shortCode(name)
  });
  return `${archived ? "📦 " : ""}${categoryName}`.slice(0, 100);
}

function buildTournamentInfoChannelName(name) {
  return applyChannelNameTemplate(
    config.tournamentInfoChannelFormat,
    { tournamentName: name, short: shortCode(name) },
    "informatie"
  );
}

function buildTournamentPlanningChannelName(name) {
  return applyChannelNameTemplate(
    config.tournamentPlanningChannelFormat,
    { tournamentName: name, short: shortCode(name) },
    "planning"
  );
}

function buildDateFormatter(timezone) {
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone || config.timezone
  });
}

function formatDateTime(iso, timezone) {
  if (!iso) return "nog niet gepland";
  return buildDateFormatter(timezone).format(new Date(iso));
}

function getOffsetMs(timeZone, date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
    Number(values.hour),
    Number(values.minute),
    Number(values.second)
  );
  return asUtc - date.getTime();
}

function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
  let utc = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  let offset = getOffsetMs(timeZone, utc);
  utc = new Date(utc.getTime() - offset);
  offset = getOffsetMs(timeZone, utc);
  return new Date(Date.UTC(year, month - 1, day, hour, minute, 0) - offset);
}

function parseDateTimeInput(input, timezone) {
  const text = String(input || "").trim().toLowerCase();
  const now = new Date();

  let match = text.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s+(\d{1,2})[:.](\d{2})$/);
  if (match) {
    const [, day, month, year, hour, minute] = match.map(Number);
    return zonedTimeToUtc(year, month, day, hour, minute, timezone);
  }

  match = text.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s+(\d{1,2})[:.](\d{2})$/);
  if (match) {
    const [, year, month, day, hour, minute] = match.map(Number);
    return zonedTimeToUtc(year, month, day, hour, minute, timezone);
  }

  const months = {
    januari: 1,
    februari: 2,
    maart: 3,
    april: 4,
    mei: 5,
    juni: 6,
    juli: 7,
    augustus: 8,
    september: 9,
    oktober: 10,
    november: 11,
    december: 12
  };
  match = text.match(/^(\d{1,2})\s+([a-z]+)(?:\s+(\d{4}))?\s+(\d{1,2})[:.](\d{2})$/);
  if (match && months[match[2]]) {
    const day = Number(match[1]);
    const month = months[match[2]];
    let year = match[3] ? Number(match[3]) : now.getFullYear();
    let parsed = zonedTimeToUtc(year, month, day, Number(match[4]), Number(match[5]), timezone);
    if (!match[3] && parsed.getTime() < now.getTime() - 86400000) {
      year += 1;
      parsed = zonedTimeToUtc(year, month, day, Number(match[4]), Number(match[5]), timezone);
    }
    return parsed;
  }

  const parsed = new Date(input);
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return null;
}

function buildTeamEmbed(guildData, teamKey) {
  const team = getTeam(guildData, teamKey);
  if (!team) {
    return new EmbedBuilder()
      .setTitle(`${teamKey} is nog niet ingesteld`)
      .setColor(0xe67e22)
      .setDescription(`Gebruik /setup-team om ${teamKey} aan categorieen, kanalen en rol te koppelen.`);
  }

  const players = Object.values(team.players || {});
  return new EmbedBuilder()
    .setTitle(`Team ${teamKey}`)
    .setColor(teamKey === "DL" ? 0x2ecc71 : 0x3498db)
    .addFields(
      { name: "Teamrol", value: teamMention(team) || "niet ingesteld", inline: true },
      { name: "Hoofdcategorie", value: channelMention(team.rootCategoryId), inline: true },
      { name: "Algemeen", value: channelMention(team.generalChannelId), inline: true },
      { name: "Agenda", value: channelMention(team.agendaChannelId), inline: true },
      { name: "Beschikbaarheid", value: channelMention(team.availabilityChannelId), inline: true },
      {
        name: `Spelers (${players.length})`,
        value: players.length
          ? players
              .slice(0, 20)
              .map((player) => `${userLabel(player.userId, player.name)}${player.name ? ` - ${player.name}` : ""}`)
              .join("\n")
          : "Nog geen spelers opgeslagen.",
        inline: false
      }
    );
}

function buildDashboardEmbed(guildData) {
  const activeTournaments = Object.values(guildData.tournaments).filter((tournament) => !tournament.archivedAt);
  const scheduledMatches = Object.values(guildData.matches).filter((match) => match.status === STATUS.SCHEDULED);
  const openMatches = Object.values(guildData.matches).filter((match) => match.status === STATUS.NEEDS_SCHEDULE);

  const teamLines = ["DL", "DLx"].map((teamKey) => {
    const team = guildData.teams[teamKey];
    if (!team) return `${teamKey}: nog niet ingesteld`;
    return `${teamKey}: ${channelMention(team.rootCategoryId)} | agenda ${channelMention(team.agendaChannelId)}`;
  });

  const nextMatches = scheduledMatches
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime())
    .slice(0, 6)
    .map(
      (match) =>
        `${STATUS_EMOJI[match.status]} **${match.teamKey}** vs ${match.opponent} (${match.round}) - ${formatDateTime(
          match.scheduledAt,
          guildData.settings.timezone
        )}`
    );

  return new EmbedBuilder()
    .setTitle("Esports Planning Dashboard")
    .setColor(0x5865f2)
    .setDescription("Gebruik de knoppen voor snelle acties, of slash commands voor volledige controle.")
    .addFields(
      { name: "Teams", value: teamLines.join("\n"), inline: false },
      {
        name: "Overzicht",
        value:
          `Actieve toernooien: **${activeTournaments.length}**\n` +
          `Matches te plannen: **${openMatches.length}**\n` +
          `Geplande matches: **${scheduledMatches.length}**`,
        inline: true
      },
      {
        name: "Volgende geplande matches",
        value: nextMatches.length ? nextMatches.join("\n") : "Geen geplande matches.",
        inline: false
      }
    );
}

function dashboardRows() {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("dash:refresh").setLabel("Vernieuwen").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("dash:team:DL").setLabel("DL").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("dash:team:DLx").setLabel("DLx").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("dash:reminders").setLabel("Reminders").setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("dash:availability:DL").setLabel("Beschikbaarheid DL").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("dash:availability:DLx").setLabel("Beschikbaarheid DLx").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId("dash:tournament:DL").setLabel("Toernooi DL").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("dash:tournament:DLx").setLabel("Toernooi DLx").setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("dash:match:DL").setLabel("Match DL").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("dash:match:DLx").setLabel("Match DLx").setStyle(ButtonStyle.Secondary)
    )
  ];
}

function createDraftEmbed(action) {
  const embed = new EmbedBuilder()
    .setTitle("Actie gevonden")
    .setColor(0xf1c40f)
    .setDescription("Controleer dit even voordat de bot iets aanmaakt of wijzigt.");

  if (action.type === "availability") {
    embed.addFields(
      { name: "Actie", value: "Beschikbaarheid vragen", inline: true },
      { name: "Team", value: action.teamKey, inline: true },
      { name: "Tijden", value: action.slots.map((slot, index) => `${index + 1}. ${slot}`).join("\n") }
    );
  }

  if (action.type === "tournament_create") {
    embed.addFields(
      { name: "Actie", value: "Toernooi aanmaken", inline: true },
      { name: "Team", value: action.teamKey, inline: true },
      { name: "Toernooi", value: action.name }
    );
  }

  if (action.type === "match_create") {
    embed.addFields(
      { name: "Actie", value: "Match/ronde aanmaken", inline: true },
      { name: "Team", value: action.teamKey, inline: true },
      { name: "Toernooi", value: action.tournament },
      { name: "Tegenstander", value: action.opponent, inline: true },
      { name: "Ronde", value: action.round, inline: true }
    );
  }

  if (action.type === "tournament_archive") {
    embed.addFields(
      { name: "Actie", value: "Toernooi archiveren", inline: true },
      { name: "Team", value: action.teamKey, inline: true },
      { name: "Toernooi", value: action.tournament }
    );
  }

  return embed;
}

function pendingRows(id) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`pending:confirm:${id}`).setLabel("Bevestigen").setStyle(ButtonStyle.Success),
      new ButtonBuilder().setCustomId(`pending:cancel:${id}`).setLabel("Annuleren").setStyle(ButtonStyle.Secondary)
    )
  ];
}

async function cloneCategoryPosition(sourceCategory, newCategory) {
  if (!sourceCategory || !newCategory) return;
  try {
    await newCategory.setPosition(sourceCategory.position + 1);
  } catch (error) {
    console.warn("Kon categoriepositie niet aanpassen:", error.message);
  }
}

function categoryPermissionOverwrites(category) {
  if (!category?.permissionOverwrites?.cache) return undefined;
  return category.permissionOverwrites.cache.map((overwrite) => ({
    id: overwrite.id,
    type: overwrite.type,
    allow: overwrite.allow.bitfield,
    deny: overwrite.deny.bitfield
  }));
}

async function fetchTextChannel(guild, channelId) {
  if (!channelId) return null;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  return channel?.type === ChannelType.GuildText ? channel : null;
}

async function sendToChannel(guild, channelId, payload) {
  const channel = await fetchTextChannel(guild, channelId);
  if (!channel) return null;
  return channel.send(payload).catch((error) => {
    console.warn(`Kon bericht niet sturen naar ${channelId}:`, error.message);
    return null;
  });
}

async function setupServer(interaction) {
  const guildData = ensureGuildData(interaction.guildId);
  const controlChannel = interaction.options.getChannel("regelkamer");
  const archiveMarker = interaction.options.getChannel("archief_marker");
  const timezone = interaction.options.getString("tijdzone");

  guildData.settings.controlChannelId = controlChannel?.id || guildData.settings.controlChannelId || config.controlChannelId;
  guildData.settings.archiveMarkerCategoryId =
    archiveMarker?.id || guildData.settings.archiveMarkerCategoryId || null;
  guildData.settings.timezone = timezone || guildData.settings.timezone || config.timezone;
  await store.persist();

  await interaction.reply({
    ephemeral: true,
    embeds: [
      new EmbedBuilder()
        .setTitle("Server ingesteld")
        .setColor(0x2ecc71)
        .addFields(
          { name: "Regelkamer", value: channelMention(guildData.settings.controlChannelId), inline: true },
          { name: "Archief marker", value: channelMention(guildData.settings.archiveMarkerCategoryId), inline: true },
          { name: "Tijdzone", value: guildData.settings.timezone, inline: true }
        )
    ]
  });
}

async function setupTeam(interaction) {
  const teamKey = normalizeTeam(interaction.options.getString("team"));
  const category = interaction.options.getChannel("categorie");
  const role = interaction.options.getRole("rol");
  const general = interaction.options.getChannel("algemeen");
  const agenda = interaction.options.getChannel("agenda");
  const availability = interaction.options.getChannel("beschikbaarheid");
  const guildData = ensureGuildData(interaction.guildId);

  guildData.teams[teamKey] = {
    ...(guildData.teams[teamKey] || {}),
    teamKey,
    roleId: role.id,
    rootCategoryId: category.id,
    generalChannelId: general.id,
    agendaChannelId: agenda.id,
    availabilityChannelId: availability.id,
    players: guildData.teams[teamKey]?.players || {}
  };
  guildData.settings.timezone ||= config.timezone;
  await store.persist();

  await interaction.reply({
    ephemeral: true,
    embeds: [buildTeamEmbed(guildData, teamKey)]
  });
}

async function playerAdd(interaction) {
  const teamKey = normalizeTeam(interaction.options.getString("team"));
  const user = interaction.options.getUser("speler");
  const name = interaction.options.getString("naam") || user.globalName || user.username;
  const guildData = ensureGuildData(interaction.guildId);
  const team = requireTeam(guildData, teamKey);

  team.players ||= {};
  team.players[user.id] = {
    userId: user.id,
    name,
    addedAt: new Date().toISOString()
  };
  await store.persist();

  await interaction.reply({
    ephemeral: true,
    content: `${userLabel(user.id)} is toegevoegd aan ${teamKey}.`
  });
}

async function playerRemove(interaction) {
  const teamKey = normalizeTeam(interaction.options.getString("team"));
  const user = interaction.options.getUser("speler");
  const guildData = ensureGuildData(interaction.guildId);
  const team = requireTeam(guildData, teamKey);

  delete team.players?.[user.id];
  await store.persist();

  await interaction.reply({
    ephemeral: true,
    content: `${userLabel(user.id)} is verwijderd uit ${teamKey}.`
  });
}

async function createAvailability(guild, guildData, teamKey, slots, title, actorId) {
  const team = requireTeam(guildData, teamKey);
  const cleanSlots = slots.map((slot) => slot.trim()).filter(Boolean).slice(0, SLOT_EMOJIS.length);
  if (!cleanSlots.length) throw new Error("Ik heb minimaal een datum/tijd nodig.");

  const availabilityChannel = await fetchTextChannel(guild, team.availabilityChannelId);
  if (!availabilityChannel) throw new Error(`Het beschikbaarheidskanaal voor ${teamKey} bestaat niet of is geen tekstkanaal.`);

  const checkId = makeId("a");
  const lines = cleanSlots.map((slot, index) => `${SLOT_EMOJIS[index]} ${slot}`);
  const embed = new EmbedBuilder()
    .setTitle(title || `Beschikbaarheid ${teamKey}`)
    .setColor(teamKey === "DL" ? 0x2ecc71 : 0x3498db)
    .setDescription(
      `${teamMention(team)} klik op alle tijden waarop je kunt.\n\n${lines.join("\n")}\n${CANNOT_EMOJI} Ik kan niet`
    )
    .setFooter({ text: `Check ID: ${checkId}` });

  const message = await availabilityChannel.send({
    content: teamMention(team),
    embeds: [embed],
    allowedMentions: { roles: team.roleId ? [team.roleId] : [] }
  });

  for (let index = 0; index < cleanSlots.length; index += 1) {
    await message.react(SLOT_EMOJIS[index]).catch(() => null);
  }
  await message.react(CANNOT_EMOJI).catch(() => null);

  guildData.availabilityChecks[checkId] = {
    id: checkId,
    teamKey,
    title: title || `Beschikbaarheid ${teamKey}`,
    slots: cleanSlots.map((label, index) => ({ emoji: SLOT_EMOJIS[index], label })),
    cannotEmoji: CANNOT_EMOJI,
    channelId: availabilityChannel.id,
    messageId: message.id,
    createdBy: actorId,
    createdAt: new Date().toISOString()
  };
  await store.persist();
  return guildData.availabilityChecks[checkId];
}

async function fetchAvailabilityResults(guild, check) {
  const channel = await fetchTextChannel(guild, check.channelId);
  if (!channel) throw new Error("Ik kan het beschikbaarheidskanaal niet meer vinden.");
  const message = await channel.messages.fetch(check.messageId);
  const results = [];

  for (const slot of [...check.slots, { emoji: check.cannotEmoji, label: "Ik kan niet" }]) {
    const reaction = message.reactions.cache.get(slot.emoji) || (await message.reactions.resolve(slot.emoji));
    let users = [];
    if (reaction) {
      const fetched = await reaction.users.fetch();
      users = fetched.filter((user) => !user.bot).map((user) => `<@${user.id}>`);
    }
    results.push({
      emoji: slot.emoji,
      label: slot.label,
      users
    });
  }

  return results;
}

function buildAvailabilityResultsEmbed(check, results) {
  return new EmbedBuilder()
    .setTitle(`Resultaten: ${check.title}`)
    .setColor(0x9b59b6)
    .setDescription(
      results
        .map((result) => {
          const users = result.users.length ? result.users.join(", ") : "nog niemand";
          return `${result.emoji} **${result.label}**\n${users}`;
        })
        .join("\n\n")
    )
    .setFooter({ text: `Check ID: ${check.id}` });
}

async function createTournament(guild, guildData, teamKey, name, info, actorId) {
  const team = requireTeam(guildData, teamKey);
  const rootCategory = await guild.channels.fetch(team.rootCategoryId).catch(() => null);
  if (!rootCategory || rootCategory.type !== ChannelType.GuildCategory) {
    throw new Error(`De hoofdcategorie van ${teamKey} bestaat niet meer.`);
  }

  const tournamentId = makeId("t");
  const category = await guild.channels.create({
    name: buildTournamentCategoryName(teamKey, name),
    type: ChannelType.GuildCategory,
    permissionOverwrites: categoryPermissionOverwrites(rootCategory)
  });
  await cloneCategoryPosition(rootCategory, category);

  const infoChannel = await guild.channels.create({
    name: buildTournamentInfoChannelName(name),
    type: ChannelType.GuildText,
    parent: category.id
  });
  let planningChannel = null;
  if (config.createTournamentPlanningChannel) {
    planningChannel = await guild.channels.create({
      name: buildTournamentPlanningChannelName(name),
      type: ChannelType.GuildText,
      parent: category.id
    });
  }

  const embed = new EmbedBuilder()
    .setTitle(`${name}`)
    .setColor(0xf1c40f)
    .setDescription(info || "Toernooi aangemaakt.")
    .addFields(
      { name: "Team", value: teamKey, inline: true },
      { name: "Toernooi ID", value: tournamentId, inline: true }
    );
  await infoChannel.send({ embeds: [embed] });

  guildData.tournaments[tournamentId] = {
    id: tournamentId,
    teamKey,
    name,
    info: info || "",
    categoryId: category.id,
    infoChannelId: infoChannel.id,
    planningChannelId: planningChannel?.id || infoChannel.id,
    createdBy: actorId,
    createdAt: new Date().toISOString()
  };
  await store.persist();
  return guildData.tournaments[tournamentId];
}

function buildMatchEmbed(match, tournament, guildData) {
  const fields = [
    { name: "Team", value: match.teamKey, inline: true },
    { name: "Tegenstander", value: match.opponent, inline: true },
    { name: "Ronde", value: match.round, inline: true },
    { name: "Status", value: `${STATUS_EMOJI[match.status]} ${STATUS_LABEL[match.status]}`, inline: true },
    { name: "Toernooi", value: tournament?.name || match.tournamentId, inline: true },
    { name: "Match ID", value: match.id, inline: true }
  ];

  if (match.scheduledAt) {
    fields.push({
      name: "Gepland",
      value: formatDateTime(match.scheduledAt, guildData.settings.timezone),
      inline: false
    });
  }

  if (match.roster?.length) {
    fields.push({ name: "Roster", value: match.roster.join(", "), inline: false });
  }

  if (match.result) {
    fields.push({ name: "Resultaat", value: match.result, inline: false });
  }

  return new EmbedBuilder()
    .setTitle(`${STATUS_EMOJI[match.status]} ${match.teamKey} vs ${match.opponent} - ${match.round}`)
    .setColor(match.status === STATUS.PLAYED ? 0x2ecc71 : match.status === STATUS.SCHEDULED ? 0xf1c40f : 0xe67e22)
    .addFields(fields);
}

async function createMatch(guild, guildData, teamKey, tournamentInput, opponent, round, actorId) {
  requireTeam(guildData, teamKey);
  const tournament = findTournament(guildData, teamKey, tournamentInput);
  if (!tournament) throw new Error(`Ik kan het toernooi "${tournamentInput}" niet vinden voor ${teamKey}.`);

  const category = await guild.channels.fetch(tournament.categoryId).catch(() => null);
  if (!category || category.type !== ChannelType.GuildCategory) {
    throw new Error("De toernooi-categorie bestaat niet meer.");
  }

  const matchId = makeId("m");
  const match = {
    id: matchId,
    teamKey,
    tournamentId: tournament.id,
    opponent,
    round,
    status: STATUS.NEEDS_SCHEDULE,
    channelId: null,
    scheduledAt: null,
    roster: [],
    reminders: config.defaultReminderMinutes.map((minutes) => ({ minutes, sent: false })),
    createdBy: actorId,
    createdAt: new Date().toISOString()
  };

  const channel = await guild.channels.create({
    name: buildMatchChannelName(match),
    type: ChannelType.GuildText,
    parent: category.id
  });
  match.channelId = channel.id;
  guildData.matches[matchId] = match;
  await store.persist();

  await channel.send({
    embeds: [buildMatchEmbed(match, tournament, guildData)]
  });
  await sendToChannel(guild, tournament.planningChannelId, {
    content: `${STATUS_EMOJI[match.status]} Nieuwe ronde/match aangemaakt: ${channelMention(channel.id)}`
  });
  return match;
}

async function renameMatchChannel(guild, match) {
  const channel = await fetchTextChannel(guild, match.channelId);
  if (!channel) return;
  const newName = buildMatchChannelName(match);
  if (channel.name !== newName) {
    await channel.setName(newName).catch((error) => console.warn("Kon matchkanaal niet hernoemen:", error.message));
  }
}

async function announceScheduledMatch(guild, guildData, match) {
  const team = requireTeam(guildData, match.teamKey);
  const tournament = guildData.tournaments[match.tournamentId];
  const embed = buildMatchEmbed(match, tournament, guildData);
  const timeText = formatDateTime(match.scheduledAt, guildData.settings.timezone);
  const content =
    `${teamMention(team)} Match voor **${tournament?.name || "toernooi"}** tegen **${match.opponent}** ` +
    `is gepland op **${timeText}**.\nRoster: ${match.roster.join(", ")}`;

  await sendToChannel(guild, match.channelId, { content, embeds: [embed], allowedMentions: { roles: team.roleId ? [team.roleId] : [] } });
  await sendToChannel(guild, team.generalChannelId, { content, allowedMentions: { roles: team.roleId ? [team.roleId] : [] } });
  await sendToChannel(guild, team.agendaChannelId, { embeds: [embed] });
  if (tournament?.planningChannelId) {
    await sendToChannel(guild, tournament.planningChannelId, { embeds: [embed] });
  }
}

async function scheduleMatch(interaction) {
  const matchId = interaction.options.getString("match_id");
  const dateTimeInput = interaction.options.getString("datum_tijd");
  const roster = parseList(interaction.options.getString("roster"));
  const reminders = parseReminderMinutes(interaction.options.getString("reminders"));
  const guildData = ensureGuildData(interaction.guildId);
  const timezone = guildData.settings.timezone || config.timezone;
  const match = guildData.matches[matchId];
  if (!match) throw new Error(`Ik kan match ${matchId} niet vinden.`);
  const scheduledAt = parseDateTimeInput(dateTimeInput, timezone);
  if (!scheduledAt) throw new Error("Ik snap de datum/tijd niet. Gebruik bijvoorbeeld: 24-05-2026 20:00.");

  match.status = STATUS.SCHEDULED;
  match.scheduledAt = scheduledAt.toISOString();
  match.roster = roster;
  match.reminders = reminders.map((minutes) => ({ minutes, sent: false }));
  match.updatedAt = new Date().toISOString();
  await store.persist();

  await renameMatchChannel(interaction.guild, match);
  await announceScheduledMatch(interaction.guild, guildData, match);

  await interaction.reply({
    ephemeral: true,
    content: `Match ${match.id} is gepland op ${formatDateTime(match.scheduledAt, timezone)}.`
  });
}

async function markMatchPlayed(interaction) {
  const matchId = interaction.options.getString("match_id");
  const result = interaction.options.getString("resultaat");
  const guildData = ensureGuildData(interaction.guildId);
  const match = guildData.matches[matchId];
  if (!match) throw new Error(`Ik kan match ${matchId} niet vinden.`);

  match.status = STATUS.PLAYED;
  match.result = result || match.result || "";
  match.playedAt = new Date().toISOString();
  await store.persist();

  await renameMatchChannel(interaction.guild, match);
  const tournament = guildData.tournaments[match.tournamentId];
  const embed = buildMatchEmbed(match, tournament, guildData);
  await sendToChannel(interaction.guild, match.channelId, { embeds: [embed] });
  await interaction.reply({
    ephemeral: true,
    content: `Match ${match.id} is gemarkeerd als gespeeld.`
  });
}

async function archiveTournament(guild, guildData, teamKey, tournamentInput, actorId) {
  const tournament = findTournament(guildData, teamKey, tournamentInput) || findTournamentLoose(guildData, teamKey, tournamentInput);
  if (!tournament) throw new Error(`Ik kan het toernooi "${tournamentInput}" niet vinden voor ${teamKey}.`);

  tournament.archivedAt = new Date().toISOString();
  tournament.archivedBy = actorId;

  const category = await guild.channels.fetch(tournament.categoryId).catch(() => null);
  if (category?.type === ChannelType.GuildCategory) {
    await category.setName(buildTournamentCategoryName(teamKey, tournament.name, true)).catch(() => null);
    const archiveMarkerId = guildData.settings.archiveMarkerCategoryId;
    if (archiveMarkerId) {
      const archiveMarker = await guild.channels.fetch(archiveMarkerId).catch(() => null);
      if (archiveMarker?.type === ChannelType.GuildCategory) {
        await cloneCategoryPosition(archiveMarker, category);
      }
    }
  }

  for (const match of Object.values(guildData.matches).filter((item) => item.tournamentId === tournament.id)) {
    if (match.status !== STATUS.PLAYED) match.status = STATUS.ARCHIVED;
    match.archivedAt = tournament.archivedAt;
    await renameMatchChannel(guild, match);
  }

  await store.persist();
  return tournament;
}

function buildRemindersEmbed(guildData) {
  const scheduled = Object.values(guildData.matches)
    .filter((match) => match.status === STATUS.SCHEDULED && match.scheduledAt)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());

  const lines = scheduled.slice(0, 15).map((match) => {
    const openReminders = match.reminders
      .filter((reminder) => !reminder.sent)
      .map((reminder) => formatReminderMinutes(reminder.minutes))
      .join(", ");
    return `**${match.teamKey}** vs ${match.opponent} (${match.round})\n${formatDateTime(
      match.scheduledAt,
      guildData.settings.timezone
    )}\nNog te sturen: ${openReminders || "geen"}`;
  });

  return new EmbedBuilder()
    .setTitle("Geplande reminders")
    .setColor(0x3498db)
    .setDescription(lines.length ? lines.join("\n\n") : "Er staan geen reminders klaar.");
}

async function sendDueReminders(client) {
  const now = Date.now();
  let changed = false;

  for (const [guildId, guildData] of Object.entries(store.state.guilds)) {
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) continue;

    for (const match of Object.values(guildData.matches)) {
      if (match.status !== STATUS.SCHEDULED || !match.scheduledAt) continue;
      const matchTime = new Date(match.scheduledAt).getTime();
      if (!Number.isFinite(matchTime)) continue;

      for (const reminder of match.reminders || []) {
        if (reminder.sent) continue;
        const sendAt = matchTime - reminder.minutes * 60 * 1000;
        if (now < sendAt) continue;

        const team = getTeam(guildData, match.teamKey);
        const tournament = guildData.tournaments[match.tournamentId];
        const content =
          `${teamMention(team)} Reminder: **${match.teamKey} vs ${match.opponent}** ` +
          `voor **${tournament?.name || "toernooi"}** begint over **${formatReminderMinutes(reminder.minutes)}**.\n` +
          `Tijd: ${formatDateTime(match.scheduledAt, guildData.settings.timezone)}\n` +
          `Roster: ${(match.roster || []).join(", ") || "nog niet ingevuld"}`;

        await sendToChannel(guild, match.channelId, {
          content,
          allowedMentions: { roles: team?.roleId ? [team.roleId] : [] }
        });
        await sendToChannel(guild, team?.agendaChannelId, {
          content,
          allowedMentions: { roles: team?.roleId ? [team.roleId] : [] }
        });
        reminder.sent = true;
        reminder.sentAt = new Date().toISOString();
        changed = true;
      }
    }
  }

  if (changed) await store.persist();
}

function parseControlText(text) {
  const raw = String(text || "").trim();
  const lower = raw.toLowerCase();
  const teamMatch = raw.match(/\b(DLx|DL)\b/i);
  const teamKey = normalizeTeam(teamMatch?.[1]);

  if (!raw || !teamKey) {
    return {
      error: "Ik mis DL of DLx in je tekst."
    };
  }

  if (lower.includes("beschikbaarheid") || lower.includes("beschikbaar")) {
    const afterColon = raw.includes(":") ? raw.split(":").slice(1).join(":") : raw.split(/\r?\n/).slice(1).join("\n");
    const slots = parseList(afterColon);
    if (!slots.length) {
      return {
        error: "Ik snap dat je beschikbaarheid wilt vragen, maar ik mis de datums/tijden. Zet ze bijvoorbeeld onder elkaar."
      };
    }
    return {
      type: "availability",
      teamKey,
      title: `Beschikbaarheid ${teamKey}`,
      slots
    };
  }

  let match = raw.match(/(?:maak\s+)?toernooi\s+(.+?)\s+(?:aan\s+)?voor\s+(DLx|DL)/i);
  if (!match) {
    match = raw.match(/(?:nieuw\s+)?toernooi\s+(.+?)\s+(DLx|DL)/i);
  }
  if (match) {
    return {
      type: "tournament_create",
      teamKey: normalizeTeam(match[2]),
      name: match[1].trim()
    };
  }

  match = raw.match(/(?:match|ronde)\s+(DLx|DL)\s+(.+?)\s+(w\d+|ro\d+|ronde\s+\d+|finale|halve finale|kwartfinale)\s+tegen\s+(.+)/i);
  if (!match) {
    match = raw.match(/(w\d+|ro\d+|ronde\s+\d+|finale|halve finale|kwartfinale).+?(?:toernooi\s+)?(.+?)\s+tegen\s+(.+)/i);
    if (match && teamKey) {
      return {
        type: "match_create",
        teamKey,
        tournament: match[2].trim(),
        round: match[1].trim(),
        opponent: match[3].trim()
      };
    }
  }
  if (match) {
    return {
      type: "match_create",
      teamKey: normalizeTeam(match[1]),
      tournament: match[2].trim(),
      round: match[3].trim(),
      opponent: match[4].trim()
    };
  }

  match = raw.match(/(?:uitgeschakeld|archiveer|archiveren).+?toernooi\s+(.+)/i);
  if (match) {
    return {
      type: "tournament_archive",
      teamKey,
      tournament: match[1].replace(/\bvoor\s+(DLx|DL)\b/i, "").trim()
    };
  }

  return {
    error:
      "Ik herken deze actie nog niet. Probeer bijvoorbeeld: `Beschikbaarheid DL:\\nmaandag 20:00\\ndinsdag 21:00` of `maak toernooi King Cup aan voor DL`."
  };
}

async function postPendingAction(source, action, userId) {
  const id = makeId("p");
  pendingActions.set(id, {
    id,
    action,
    userId,
    createdAt: Date.now()
  });

  const payload = {
    embeds: [createDraftEmbed(action)],
    components: pendingRows(id)
  };

  if (source.reply) {
    return source.reply(payload);
  }
  return source.channel.send(payload);
}

async function executePendingAction(guild, guildData, action, actorId) {
  if (action.type === "availability") {
    const check = await createAvailability(guild, guildData, action.teamKey, action.slots, action.title, actorId);
    return `Beschikbaarheidscheck aangemaakt: ${channelMention(check.channelId)} | ID: ${check.id}`;
  }

  if (action.type === "tournament_create") {
    const tournament = await createTournament(guild, guildData, action.teamKey, action.name, action.info, actorId);
    return `Toernooi aangemaakt: ${channelMention(tournament.infoChannelId)} | ID: ${tournament.id}`;
  }

  if (action.type === "match_create") {
    const match = await createMatch(
      guild,
      guildData,
      action.teamKey,
      action.tournament,
      action.opponent,
      action.round,
      actorId
    );
    return `Matchkanaal aangemaakt: ${channelMention(match.channelId)} | ID: ${match.id}`;
  }

  if (action.type === "tournament_archive") {
    const tournament = await archiveTournament(guild, guildData, action.teamKey, action.tournament, actorId);
    return `Toernooi gearchiveerd: ${tournament.name}`;
  }

  throw new Error("Deze actie ken ik niet.");
}

async function handleChatInput(interaction) {
  try {
    if (!isAllowed(interaction.member)) {
      await interaction.reply({ ephemeral: true, content: "Je hebt geen toegestane beheerrol voor deze bot." });
      return;
    }

    const guildData = ensureGuildData(interaction.guildId);
    guildData.settings.timezone ||= config.timezone;

    if (interaction.commandName === "setup-server") return setupServer(interaction);
    if (interaction.commandName === "setup-team") return setupTeam(interaction);
    if (interaction.commandName === "player-add") return playerAdd(interaction);
    if (interaction.commandName === "player-remove") return playerRemove(interaction);

    if (interaction.commandName === "team-list") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      await interaction.reply({ ephemeral: true, embeds: [buildTeamEmbed(guildData, teamKey)] });
      return;
    }

    if (interaction.commandName === "dashboard") {
      await interaction.reply({
        ephemeral: true,
        embeds: [buildDashboardEmbed(guildData)],
        components: dashboardRows()
      });
      return;
    }

    if (interaction.commandName === "availability-create") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      const slots = parseList(interaction.options.getString("tijden"));
      const title = interaction.options.getString("titel") || `Beschikbaarheid ${teamKey}`;
      const check = await createAvailability(interaction.guild, guildData, teamKey, slots, title, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Beschikbaarheidscheck aangemaakt in ${channelMention(check.channelId)}. Check ID: ${check.id}`
      });
      return;
    }

    if (interaction.commandName === "availability-results") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      const checkId = interaction.options.getString("check_id");
      const check = checkId ? guildData.availabilityChecks[checkId] : findLatestAvailabilityCheck(guildData, teamKey);
      if (!check) throw new Error("Ik kan geen beschikbaarheidscheck vinden.");
      const results = await fetchAvailabilityResults(interaction.guild, check);
      await interaction.reply({ ephemeral: true, embeds: [buildAvailabilityResultsEmbed(check, results)] });
      return;
    }

    if (interaction.commandName === "tournament-create") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      const name = interaction.options.getString("naam");
      const info = interaction.options.getString("info");
      const tournament = await createTournament(interaction.guild, guildData, teamKey, name, info, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Toernooi aangemaakt voor ${teamKey}: ${channelMention(tournament.infoChannelId)} | ID: ${tournament.id}`
      });
      return;
    }

    if (interaction.commandName === "match-create") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      const tournamentInput = interaction.options.getString("toernooi");
      const opponent = interaction.options.getString("tegenstander");
      const round = interaction.options.getString("ronde");
      const match = await createMatch(interaction.guild, guildData, teamKey, tournamentInput, opponent, round, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Match aangemaakt: ${channelMention(match.channelId)} | ID: ${match.id}`
      });
      return;
    }

    if (interaction.commandName === "match-schedule") return scheduleMatch(interaction);
    if (interaction.commandName === "match-played") return markMatchPlayed(interaction);

    if (interaction.commandName === "tournament-archive") {
      const teamKey = normalizeTeam(interaction.options.getString("team"));
      const tournamentInput = interaction.options.getString("toernooi");
      const tournament = await archiveTournament(interaction.guild, guildData, teamKey, tournamentInput, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Toernooi gearchiveerd: ${tournament.name}`
      });
      return;
    }

    if (interaction.commandName === "reminders-list") {
      await interaction.reply({ ephemeral: true, embeds: [buildRemindersEmbed(guildData)] });
      return;
    }

    if (interaction.commandName === "regel") {
      const text = interaction.options.getString("tekst");
      const action = parseControlText(text);
      if (action.error) {
        await interaction.reply({ ephemeral: true, content: action.error });
        return;
      }
      await postPendingAction(interaction, action, interaction.user.id);
      return;
    }
  } catch (error) {
    console.error(error);
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ ephemeral: true, content: `Fout: ${error.message}` });
    } else {
      await interaction.reply({ ephemeral: true, content: `Fout: ${error.message}` });
    }
  }
}

function showAvailabilityModal(interaction, teamKey) {
  const modal = new ModalBuilder()
    .setCustomId(`modal:availability:${teamKey}`)
    .setTitle(`Beschikbaarheid ${teamKey}`);

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("title")
        .setLabel("Titel")
        .setStyle(TextInputStyle.Short)
        .setRequired(false)
        .setPlaceholder("Bijvoorbeeld: Beschikbaarheid W1")
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("slots")
        .setLabel("Datums/tijden, elke optie op een nieuwe regel")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setPlaceholder("Maandag 20:00\nDinsdag 20:30\nWoensdag 21:00")
    )
  );

  return interaction.showModal(modal);
}

function showTournamentModal(interaction, teamKey) {
  const modal = new ModalBuilder()
    .setCustomId(`modal:tournament:${teamKey}`)
    .setTitle(`Toernooi ${teamKey}`);

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("name")
        .setLabel("Toernooinaam")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("info")
        .setLabel("Informatie")
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
    )
  );

  return interaction.showModal(modal);
}

function showMatchModal(interaction, teamKey) {
  const modal = new ModalBuilder()
    .setCustomId(`modal:match:${teamKey}`)
    .setTitle(`Match ${teamKey}`);

  modal.addComponents(
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("tournament")
        .setLabel("Toernooi naam of ID")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("opponent")
        .setLabel("Tegenstander")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
    ),
    new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId("round")
        .setLabel("Ronde")
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setPlaceholder("W1, RO256, finale")
    )
  );

  return interaction.showModal(modal);
}

async function handleButton(interaction) {
  try {
    if (!isAllowed(interaction.member)) {
      await interaction.reply({ ephemeral: true, content: "Je hebt geen toegestane beheerrol voor deze bot." });
      return;
    }

    const guildData = ensureGuildData(interaction.guildId);
    const [area, action, id] = interaction.customId.split(":");

    if (area === "dash") {
      if (action === "refresh") {
        await interaction.update({
          embeds: [buildDashboardEmbed(guildData)],
          components: dashboardRows()
        });
        return;
      }
      if (action === "team") {
        await interaction.reply({ ephemeral: true, embeds: [buildTeamEmbed(guildData, id)] });
        return;
      }
      if (action === "reminders") {
        await interaction.reply({ ephemeral: true, embeds: [buildRemindersEmbed(guildData)] });
        return;
      }
      if (action === "availability") return showAvailabilityModal(interaction, id);
      if (action === "tournament") return showTournamentModal(interaction, id);
      if (action === "match") return showMatchModal(interaction, id);
    }

    if (area === "pending") {
      const pendingId = id;
      const pending = pendingActions.get(pendingId);
      if (!pending) {
        await interaction.reply({ ephemeral: true, content: "Deze bevestiging is verlopen." });
        return;
      }
      if (pending.userId !== interaction.user.id && !interaction.member.permissions.has(PermissionsBitField.Flags.Administrator)) {
        await interaction.reply({ ephemeral: true, content: "Alleen de maker of een administrator kan deze actie bevestigen." });
        return;
      }

      if (action === "cancel") {
        pendingActions.delete(pendingId);
        await interaction.update({
          embeds: [
            new EmbedBuilder()
              .setTitle("Geannuleerd")
              .setColor(0x95a5a6)
              .setDescription("De actie is niet uitgevoerd.")
          ],
          components: []
        });
        return;
      }

      if (action === "confirm") {
        const result = await executePendingAction(interaction.guild, guildData, pending.action, interaction.user.id);
        pendingActions.delete(pendingId);
        await interaction.update({
          embeds: [
            new EmbedBuilder()
              .setTitle("Uitgevoerd")
              .setColor(0x2ecc71)
              .setDescription(result)
          ],
          components: []
        });
      }
    }
  } catch (error) {
    console.error(error);
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ ephemeral: true, content: `Fout: ${error.message}` });
    } else {
      await interaction.reply({ ephemeral: true, content: `Fout: ${error.message}` });
    }
  }
}

async function handleModal(interaction) {
  try {
    if (!isAllowed(interaction.member)) {
      await interaction.reply({ ephemeral: true, content: "Je hebt geen toegestane beheerrol voor deze bot." });
      return;
    }

    const [, type, teamKey] = interaction.customId.split(":");
    const guildData = ensureGuildData(interaction.guildId);
    if (type === "availability") {
      const title = interaction.fields.getTextInputValue("title") || `Beschikbaarheid ${teamKey}`;
      const slots = parseList(interaction.fields.getTextInputValue("slots"));
      const check = await createAvailability(interaction.guild, guildData, teamKey, slots, title, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Beschikbaarheidscheck aangemaakt in ${channelMention(check.channelId)}. Check ID: ${check.id}`
      });
      return;
    }

    if (type === "tournament") {
      const name = interaction.fields.getTextInputValue("name");
      const info = interaction.fields.getTextInputValue("info");
      const tournament = await createTournament(interaction.guild, guildData, teamKey, name, info, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Toernooi aangemaakt: ${channelMention(tournament.infoChannelId)} | ID: ${tournament.id}`
      });
      return;
    }

    if (type === "match") {
      const tournamentInput = interaction.fields.getTextInputValue("tournament");
      const opponent = interaction.fields.getTextInputValue("opponent");
      const round = interaction.fields.getTextInputValue("round");
      const match = await createMatch(interaction.guild, guildData, teamKey, tournamentInput, opponent, round, interaction.user.id);
      await interaction.reply({
        ephemeral: true,
        content: `Match aangemaakt: ${channelMention(match.channelId)} | ID: ${match.id}`
      });
    }
  } catch (error) {
    console.error(error);
    await interaction.reply({ ephemeral: true, content: `Fout: ${error.message}` });
  }
}

async function handleMessage(message) {
  if (!config.enableControlChannelText || message.author.bot || !message.guild) return;
  const guildData = ensureGuildData(message.guildId);
  const controlChannelId = guildData.settings.controlChannelId || config.controlChannelId;
  if (!controlChannelId || message.channelId !== controlChannelId) return;

  const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (!isAllowed(member)) return;

  const action = parseControlText(message.content);
  if (action.error) {
    await message.reply(action.error).catch(() => null);
    return;
  }
  await postPendingAction(message, action, message.author.id).catch((error) => {
    console.error(error);
  });
}

async function main() {
  if (!config.discordToken) throw new Error("DISCORD_TOKEN ontbreekt.");

  store = new StateStore(config);
  await store.init();

  if (config.registerCommandsOnStart) {
    await registerCommands();
  }

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Message, Partials.Channel, Partials.Reaction]
  });

  client.once("ready", () => {
    console.log(`Ingelogd als ${client.user.tag}`);
    setInterval(() => {
      sendDueReminders(client).catch((error) => console.error("Reminder check fout:", error));
    }, 30000);
  });

  client.on("interactionCreate", async (interaction) => {
    if (interaction.isChatInputCommand()) return handleChatInput(interaction);
    if (interaction.isButton()) return handleButton(interaction);
    if (interaction.isModalSubmit()) return handleModal(interaction);
  });

  client.on("messageCreate", handleMessage);

  await client.login(config.discordToken);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
