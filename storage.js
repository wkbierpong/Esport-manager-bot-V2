const fs = require("fs/promises");
const path = require("path");

function createEmptyState() {
  return {
    version: 1,
    guilds: {}
  };
}

class StateStore {
  constructor(config) {
    this.config = config;
    this.state = createEmptyState();
    this.pool = null;
    this.saveQueue = Promise.resolve();
  }

  async init() {
    if (this.config.databaseUrl) {
      const { Pool } = require("pg");
      this.pool = new Pool({
        connectionString: this.config.databaseUrl,
        ssl: this.config.pgSsl ? { rejectUnauthorized: false } : undefined
      });
      await this.pool.query(
        "create table if not exists esport_bot_state (key text primary key, value jsonb not null)"
      );
      const result = await this.pool.query("select value from esport_bot_state where key = $1", [
        "state"
      ]);
      this.state = result.rows[0]?.value || createEmptyState();
      await this.persist();
      return;
    }

    const filePath = path.resolve(this.config.stateFile);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    try {
      const raw = await fs.readFile(filePath, "utf8");
      this.state = JSON.parse(raw);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      this.state = createEmptyState();
      await this.persist();
    }
  }

  getGuild(guildId) {
    if (!this.state.guilds[guildId]) {
      this.state.guilds[guildId] = {
        settings: {},
        teams: {},
        tournaments: {},
        matches: {},
        availabilityChecks: {}
      };
    }
    return this.state.guilds[guildId];
  }

  async update(mutator) {
    const result = await mutator(this.state);
    await this.persist();
    return result;
  }

  async persist() {
    this.saveQueue = this.saveQueue.then(async () => {
      if (this.pool) {
        await this.pool.query(
          "insert into esport_bot_state (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value",
          ["state", this.state]
        );
        return;
      }

      const filePath = path.resolve(this.config.stateFile);
      await fs.mkdir(path.dirname(filePath), { recursive: true });
      await fs.writeFile(filePath, JSON.stringify(this.state, null, 2), "utf8");
    });
    return this.saveQueue;
  }
}

module.exports = {
  StateStore
};
