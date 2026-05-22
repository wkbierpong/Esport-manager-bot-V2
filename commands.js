const {
  ChannelType,
  SlashCommandBuilder
} = require("discord.js");

const TEAM_CHOICES = [
  { name: "DL", value: "DL" },
  { name: "DLx", value: "DLx" }
];

function teamOption(command) {
  return command.addStringOption((option) =>
    option
      .setName("team")
      .setDescription("Kies het team.")
      .setRequired(true)
      .addChoices(...TEAM_CHOICES)
  );
}

const commands = [
  new SlashCommandBuilder()
    .setName("setup-server")
    .setDescription("Stel de algemene serverinstellingen van de esports bot in.")
    .addChannelOption((option) =>
      option
        .setName("regelkamer")
        .setDescription("Kanaal waar je normale tekst naar de bot kunt sturen.")
        .addChannelTypes(ChannelType.GuildText)
    )
    .addChannelOption((option) =>
      option
        .setName("archief_marker")
        .setDescription("Categorie waar archief-categorieen onder geplaatst worden.")
        .addChannelTypes(ChannelType.GuildCategory)
    )
    .addStringOption((option) =>
      option
        .setName("tijdzone")
        .setDescription("Bijvoorbeeld Europe/Amsterdam.")
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("setup-team")
      .setDescription("Koppel DL of DLx aan de juiste categorie, rol en kanalen.")
  )
    .addChannelOption((option) =>
      option
        .setName("categorie")
        .setDescription("De hoofdcategorie van dit team.")
        .addChannelTypes(ChannelType.GuildCategory)
        .setRequired(true)
    )
    .addRoleOption((option) =>
      option
        .setName("rol")
        .setDescription("Teamrol die genoemd wordt bij beschikbaarheid/reminders.")
        .setRequired(true)
    )
    .addChannelOption((option) =>
      option
        .setName("algemeen")
        .setDescription("Algemeen kanaal van dit team.")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addChannelOption((option) =>
      option
        .setName("agenda")
        .setDescription("Agenda/planning kanaal van dit team.")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    )
    .addChannelOption((option) =>
      option
        .setName("beschikbaarheid")
        .setDescription("Kanaal voor beschikbaarheidschecks.")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("player-add")
      .setDescription("Voeg een speler toe aan DL of DLx voor overzichten/rosters.")
  )
    .addUserOption((option) =>
      option
        .setName("speler")
        .setDescription("Discord gebruiker.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("naam")
        .setDescription("Optionele naam zoals jullie hem in rosters gebruiken.")
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("player-remove")
      .setDescription("Verwijder een speler uit DL of DLx.")
  ).addUserOption((option) =>
    option
      .setName("speler")
      .setDescription("Discord gebruiker.")
      .setRequired(true)
  ),

  teamOption(
    new SlashCommandBuilder()
      .setName("team-list")
      .setDescription("Toon teaminstellingen en spelers.")
  ),

  new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("Open het esports dashboard met knoppen voor DL/DLx."),

  teamOption(
    new SlashCommandBuilder()
      .setName("availability-create")
      .setDescription("Maak een beschikbaarheidscheck met emoji reacties.")
  )
    .addStringOption((option) =>
      option
        .setName("tijden")
        .setDescription("Zet elke datum/tijd op een nieuwe regel, of scheid met komma's.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("titel")
        .setDescription("Bijvoorbeeld: Beschikbaarheid voor W1.")
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("availability-results")
      .setDescription("Toon de reacties op een beschikbaarheidscheck.")
  ).addStringOption((option) =>
    option
      .setName("check_id")
      .setDescription("Optioneel. Laat leeg voor de laatste check van dit team.")
  ),

  teamOption(
    new SlashCommandBuilder()
      .setName("tournament-create")
      .setDescription("Maak een toernooi-categorie voor DL of DLx.")
  )
    .addStringOption((option) =>
      option
        .setName("naam")
        .setDescription("Naam van het toernooi.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("info")
        .setDescription("Optionele korte informatie.")
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("match-create")
      .setDescription("Maak een ronde/match kanaal onder een toernooi.")
  )
    .addStringOption((option) =>
      option
        .setName("toernooi")
        .setDescription("Naam of ID van het toernooi.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("tegenstander")
        .setDescription("Naam van de tegenstander.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("ronde")
        .setDescription("Bijvoorbeeld W1, RO256, halve finale.")
        .setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("match-schedule")
    .setDescription("Plan een match, post updates en zet reminders klaar.")
    .addStringOption((option) =>
      option
        .setName("match_id")
        .setDescription("ID van de match, bijvoorbeeld m_ab12cd.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("datum_tijd")
        .setDescription("Gebruik bij voorkeur dd-mm-jjjj uu:mm, bijvoorbeeld 24-05-2026 20:00.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("roster")
        .setDescription("Namen van spelers, gescheiden met komma's.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("reminders")
        .setDescription("Optioneel in minuten, bijvoorbeeld 1440,60,15.")
    ),

  new SlashCommandBuilder()
    .setName("match-played")
    .setDescription("Markeer een match als gespeeld.")
    .addStringOption((option) =>
      option
        .setName("match_id")
        .setDescription("ID van de match.")
        .setRequired(true)
    )
    .addStringOption((option) =>
      option
        .setName("resultaat")
        .setDescription("Optioneel, bijvoorbeeld 2-1 winst.")
    ),

  teamOption(
    new SlashCommandBuilder()
      .setName("tournament-archive")
      .setDescription("Archiveer een toernooi en zet alle channels weg.")
  ).addStringOption((option) =>
    option
      .setName("toernooi")
      .setDescription("Naam of ID van het toernooi.")
      .setRequired(true)
  ),

  new SlashCommandBuilder()
    .setName("reminders-list")
    .setDescription("Toon geplande reminders."),

  new SlashCommandBuilder()
    .setName("regel")
    .setDescription("Laat de bot normale tekst omzetten naar een actie met bevestiging.")
    .addStringOption((option) =>
      option
        .setName("tekst")
        .setDescription("Bijvoorbeeld: maak toernooi King Cup aan voor DL")
        .setRequired(true)
    )
].map((command) => command.toJSON());

module.exports = {
  commands,
  TEAM_CHOICES
};
