// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require("path");

const dotenvPath = process.env.DOTENV_CONFIG_PATH || "./.env";
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("dotenv").config({ path: dotenvPath });

// Historical seeds contain destructive demo/auth resets and dated content replays.
// They are retained as evidence, never a publication or normal startup mechanism.
if (process.argv.some((argument) => /^seed:/.test(argument))) {
  throw new Error("Generic Knex seeds are retired. Use the coordinator publish-books data-package workflow; historical seed files must not be executed.");
}

if (process.env.DATABASE_URL) {
  const targetHost = new URL(process.env.DATABASE_URL).hostname.toLowerCase();
  if (!["localhost", "127.0.0.1", "db", "[::1]", "::1"].includes(targetHost)) {
    throw new Error("Generic Knex commands require a local development database. Remote database operations need a separately reviewed, explicit workflow.");
  }
}

const knexEnvironmentIndex = process.argv.indexOf("--env");
const requestedKnexEnvironment =
  knexEnvironmentIndex >= 0 ? process.argv[knexEnvironmentIndex + 1] : undefined;
const targetsProductionDatabase =
  path.basename(dotenvPath) === ".env.prod" || requestedKnexEnvironment === "production";

if (targetsProductionDatabase) {
  throw new Error(
    "Production Knex commands are disabled. Use `make prod.book.publish file=<committed new-book seed>`; the guarded publisher creates and verifies a full backup before the only allowed production mutation."
  );
}

const createKnexConfig = (connString) => {
  if (!connString) {
    throw new Error("DATABASE_URL environment variable is not set");
  }

  const url = new URL(connString);
  const client = url.protocol.slice(0, -1);

  // Only PostgreSQL is supported
  if (client !== "postgres" && client !== "postgresql") {
    throw new Error(
      `Only PostgreSQL is supported. Use postgres:// or postgresql:// connection strings.`
    );
  }

  // Parse search params into options
  const options = {};
  let ssl = false;
  url.searchParams.forEach((value, key) => {
    options[key] = value;
    if (key === "sslmode" && value === "require") {
      ssl = { rejectUnauthorized: true };
    }
    if (key === "channel_binding" && value === "require") {
      // pg supports channel_binding, but Knex doesn't need to set anything special
    }
  });

  return {
    client: "pg",
    connection: {
      host: url.hostname,
      port: Number(url.port) || 5432,
      user: url.username,
      password: url.password,
      database: url.pathname.slice(1),
      ...options,
      ...(ssl ? { ssl } : {}),
    },
  };
};

const connectionConfig = createKnexConfig(process.env.DATABASE_URL || "");

/**
 * Knex configuration file - PostgreSQL Only
 * @type { Object.<string, import("knex").Knex.Config> }
 */
module.exports = {
  development: {
    ...connectionConfig,
    migrations: {
      directory: "./knex/migrations",
    },
    seeds: {
      directory: "./knex/disabled-seeds",
    },
  },

  test: {
    ...connectionConfig,
    migrations: {
      directory: "./knex/migrations",
    },
    seeds: {
      directory: "./knex/disabled-seeds",
    },
  },

  production: {
    ...connectionConfig,
    migrations: {
      directory: "./knex/migrations",
    },
    seeds: {
      directory: "./knex/disabled-seeds",
    },
    pool: {
      min: 2,
      max: 10,
    },
  },
};
