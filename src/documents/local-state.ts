import { randomUUID } from "node:crypto";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export class LocalState {
  private connection?: DatabaseSync;
  constructor(private readonly path: string) {}

  private get database() {
    if (!this.connection) {
      mkdirSync(dirname(this.path), { mode: 0o700, recursive: true });
      closeSync(openSync(this.path, "a", 0o600));
      const database = new DatabaseSync(this.path, { timeout: 2000 });
      try {
        database.exec(
          "CREATE TABLE IF NOT EXISTS bindings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT",
        );
      } catch (error) {
        database.close();
        throw error;
      }
      this.connection = database;
    }
    return this.connection;
  }

  get(key: string[]) {
    const row = this.database
      .prepare("SELECT value FROM bindings WHERE key = ?")
      .get(JSON.stringify(key));
    return row?.value as string | undefined;
  }

  save(key: string[], value: string) {
    this.database
      .prepare(
        "INSERT INTO bindings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(JSON.stringify(key), value);
  }

  stableId(key: string[]) {
    this.database
      .prepare("INSERT INTO bindings VALUES (?, ?) ON CONFLICT(key) DO NOTHING")
      .run(JSON.stringify(key), randomUUID());
    const value = this.get(key);
    if (!value) throw new Error("Local binding missing");
    return value;
  }
}
