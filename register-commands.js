const { REST } = require("@discordjs/rest");
const { Routes } = require("discord-api-types/v10");
const config = require("./config");
const { commands } = require("./commands");

async function registerCommands() {
  if (!config.discordToken) {
    throw new Error("DISCORD_TOKEN ontbreekt.");
  }
  if (!config.clientId) {
    throw new Error("DISCORD_CLIENT_ID ontbreekt.");
  }
  if (!config.guildId) {
    throw new Error("DISCORD_GUILD_ID ontbreekt.");
  }

  const rest = new REST({ version: "10" }).setToken(config.discordToken);
  await rest.put(Routes.applicationGuildCommands(config.clientId, config.guildId), {
    body: commands
  });

  console.log("Slash commands geregistreerd voor deze Discord-server.");
}

if (require.main === module) {
  registerCommands().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

module.exports = {
  registerCommands
};
