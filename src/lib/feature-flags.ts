import { getPrisma } from "@/lib/prisma";

export type FeatureFlagKey =
  | "analytics"
  | "webhooks"
  | "payroll_export"
  | "test_mode";

export interface FeatureFlagDefinition {
  key: FeatureFlagKey;
  label: string;
  description: string;
  envVar: string;
  defaultEnabled: boolean;
}

export const FEATURE_FLAG_DEFINITIONS: readonly FeatureFlagDefinition[] = [
  {
    key: "analytics",
    label: "Analytics Dashboard",
    description:
      "Show the Analytics navigation item and enable the /api/analytics reporting endpoint.",
    envVar: "FEATURE_FLAG_ANALYTICS",
    defaultEnabled: true,
  },
  {
    key: "webhooks",
    label: "Outgoing Webhooks",
    description:
      "Allow managing webhook endpoints and dispatching attendance or invite events.",
    envVar: "FEATURE_FLAG_WEBHOOKS",
    defaultEnabled: true,
  },
  {
    key: "payroll_export",
    label: "Payroll Exports",
    description:
      "Allow Project Managers to download monthly payroll CSV and JSON reports.",
    envVar: "FEATURE_FLAG_PAYROLL_EXPORT",
    defaultEnabled: true,
  },
  {
    key: "test_mode",
    label: "Test Mode",
    description:
      "Show the Test mode toggle and GPS coordinate simulator on the Check-in desk.",
    envVar: "FEATURE_FLAG_TEST_MODE",
    defaultEnabled: true,
  },
] as const;

export const FEATURE_FLAG_KEYS = new Set<string>(
  FEATURE_FLAG_DEFINITIONS.map((d) => d.key)
);

export type FeatureFlagsMap = Record<FeatureFlagKey, boolean>;

export type FeatureFlagSource = "env" | "org" | "default";

export interface FeatureFlagItem {
  key: FeatureFlagKey;
  label: string;
  description: string;
  enabled: boolean;
  source: FeatureFlagSource;
  lockedByEnv: boolean;
  defaultEnabled: boolean;
  envVar: string;
}

export function isFeatureFlagKey(value: string): value is FeatureFlagKey {
  return FEATURE_FLAG_KEYS.has(value);
}

function readEnvOverride(envVar: string): boolean | null {
  const raw = process.env[envVar]?.trim().toLowerCase();
  if (!raw) return null;
  if (raw === "true" || raw === "1" || raw === "on" || raw === "yes") return true;
  if (raw === "false" || raw === "0" || raw === "off" || raw === "no") return false;
  return null;
}

function isUndefinedTableError(err: unknown): boolean {
  if (!err || typeof err !== "object" || !("code" in err)) return false;
  const code = (err as { code?: string }).code;
  return code === "P2021" || code === "42P01";
}

function buildResult(
  orgOverrides: Map<string, boolean>,
  tableAvailable: boolean
): {
  flags: FeatureFlagsMap;
  items: FeatureFlagItem[];
  tableAvailable: boolean;
} {
  const flags = {} as FeatureFlagsMap;
  const items: FeatureFlagItem[] = [];

  for (const def of FEATURE_FLAG_DEFINITIONS) {
    const envOverride = readEnvOverride(def.envVar);
    let enabled: boolean;
    let source: FeatureFlagSource;

    if (envOverride !== null) {
      enabled = envOverride;
      source = "env";
    } else if (orgOverrides.has(def.key)) {
      enabled = Boolean(orgOverrides.get(def.key));
      source = "org";
    } else {
      enabled = def.defaultEnabled;
      source = "default";
    }

    flags[def.key] = enabled;
    items.push({
      key: def.key,
      label: def.label,
      description: def.description,
      enabled,
      source,
      lockedByEnv: envOverride !== null,
      defaultEnabled: def.defaultEnabled,
      envVar: def.envVar,
    });
  }

  return { flags, items, tableAvailable };
}

export async function getOrgFeatureFlags(orgId: string): Promise<{
  flags: FeatureFlagsMap;
  items: FeatureFlagItem[];
  tableAvailable: boolean;
}> {
  const orgOverrides = new Map<string, boolean>();
  let tableAvailable = true;

  try {
    const rows = await getPrisma().orgFeatureFlag.findMany({
      where: { orgId },
      select: { flagKey: true, enabled: true },
    });
    for (const row of rows) {
      if (isFeatureFlagKey(row.flagKey)) {
        orgOverrides.set(row.flagKey, Boolean(row.enabled));
      }
    }
  } catch (err) {
    if (isUndefinedTableError(err)) {
      tableAvailable = false;
    } else {
      throw err;
    }
  }

  return buildResult(orgOverrides, tableAvailable);
}

export async function isFeatureEnabled(
  orgId: string,
  key: FeatureFlagKey
): Promise<boolean> {
  const def = FEATURE_FLAG_DEFINITIONS.find((d) => d.key === key);
  if (!def) return false;

  const envOverride = readEnvOverride(def.envVar);
  if (envOverride !== null) {
    return envOverride;
  }

  try {
    const row = await getPrisma().orgFeatureFlag.findUnique({
      where: { orgId_flagKey: { orgId, flagKey: key } },
      select: { enabled: true },
    });
    if (row) {
      return Boolean(row.enabled);
    }
  } catch (err) {
    if (!isUndefinedTableError(err)) {
      throw err;
    }
  }

  return def.defaultEnabled;
}

export async function setOrgFeatureFlag(input: {
  orgId: string;
  key: FeatureFlagKey;
  enabled: boolean;
  updatedBy?: string | null;
}): Promise<
  | { ok: true }
  | { ok: false; code: "env_locked" | "migration_missing"; message: string }
> {
  const def = FEATURE_FLAG_DEFINITIONS.find((d) => d.key === input.key);
  if (!def) {
    return {
      ok: false,
      code: "migration_missing",
      message: "Unknown feature flag key.",
    };
  }

  if (readEnvOverride(def.envVar) !== null) {
    return {
      ok: false,
      code: "env_locked",
      message: `${def.label} is locked by the ${def.envVar} environment variable.`,
    };
  }

  try {
    await getPrisma().orgFeatureFlag.upsert({
      where: {
        orgId_flagKey: {
          orgId: input.orgId,
          flagKey: input.key,
        },
      },
      create: {
        orgId: input.orgId,
        flagKey: input.key,
        enabled: input.enabled,
        updatedBy: input.updatedBy ?? null,
        updatedAt: new Date(),
      },
      update: {
        enabled: input.enabled,
        updatedBy: input.updatedBy ?? null,
        updatedAt: new Date(),
      },
    });
    return { ok: true };
  } catch (err) {
    if (isUndefinedTableError(err)) {
      return {
        ok: false,
        code: "migration_missing",
        message:
          "Feature flags table is not initialized yet. Run supabase/migrations/20261226_org_feature_flags.sql to enable per-org persistence.",
      };
    }
    throw err;
  }
}
