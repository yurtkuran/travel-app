import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { getSqlClient } from "@/db/client";
import {
  ImportBundleError,
  importPlaces,
  type ImportResult,
} from "@/features/import/server/import-places";

import { readArgument, requireArgument } from "./arguments";

const usage = `Usage: pnpm places:import <bundle.json> --as <admin email> [options]

Imports places from a bundle as unpublished drafts for review. Every place is
checked first; if any has a problem, nothing is written.

Options:
  --dry-run           Check and report without writing anything
  --create-cities     Create cities the bundle names that do not exist yet
  --allow-duplicates  Import even when the city already has a place by that name
  --results <file>    Also write the results as JSON, for example to record
                      which new place each bundle entry became`;

const statusLabels: Record<ImportResult["status"], string> = {
  created: "created",
  duplicate: "exists",
  failed: "FAILED",
  invalid: "INVALID",
  would_create: "would create",
};

async function main() {
  const flags = new Set(process.argv.filter((value) => value.startsWith("--")));
  const bundlePath = process.argv
    .slice(2)
    .find(
      (value, index, values) =>
        !value.startsWith("--") &&
        !["--as", "--results"].includes(values[index - 1] ?? ""),
    );
  if (!bundlePath || flags.has("--help")) {
    process.stdout.write(`${usage}\n`);
    if (!flags.has("--help")) process.exitCode = 1;
    return;
  }

  const email = requireArgument("as").trim().toLowerCase();
  const sql = getSqlClient();
  const [admin] = await sql<{ id: string }[]>`
    select id from "user"
     where lower(email) = ${email} and role = 'admin' and not banned
  `;
  if (!admin) throw new Error("Active administrator not found");

  const file = path.resolve(bundlePath);
  let bundle: unknown;
  try {
    bundle = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    throw new ImportBundleError(
      `Could not read ${bundlePath}: ${error instanceof Error ? error.message : error}`,
    );
  }

  const dryRun = flags.has("--dry-run");
  const report = await importPlaces({ id: admin.id, role: "admin" }, bundle, {
    allowDuplicates: flags.has("--allow-duplicates"),
    baseDirectory: path.dirname(file),
    createCities: flags.has("--create-cities"),
    dryRun,
  });

  const lines: string[] = [];
  for (const city of report.cities) {
    lines.push(`${dryRun ? "would create city" : "created city"}  ${city}`);
  }
  for (const result of report.results) {
    const where = result.placeId ? `  /admin/places/${result.placeId}` : "";
    lines.push(
      `${statusLabels[result.status].padEnd(12)}  ${result.ref}  ${result.name}${where}`,
    );
    for (const error of result.errors) lines.push(`    error: ${error}`);
    for (const warning of result.warnings) lines.push(`    note: ${warning}`);
  }
  const count = (status: ImportResult["status"]) =>
    report.results.filter((result) => result.status === status).length;
  lines.push(
    "",
    report.ok
      ? dryRun
        ? `Dry run: ${count("would_create")} would be created, ${count("duplicate")} already exist. Nothing was written.`
        : `Imported ${count("created")} as unpublished drafts; ${count("duplicate")} already existed.`
      : dryRun || count("invalid")
        ? `Nothing was imported: fix the ${count("invalid")} invalid ${count("invalid") === 1 ? "place" : "places"} and run again.`
        : `${count("failed")} failed and were rolled back; ${count("created")} were imported.`,
  );
  process.stdout.write(`${lines.join("\n")}\n`);

  const resultsPath = readArgument("results");
  if (resultsPath) {
    await writeFile(
      path.resolve(resultsPath),
      `${JSON.stringify({ dryRun, ...report }, null, 2)}\n`,
    );
  }
  if (!report.ok) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await getSqlClient().end();
  });
