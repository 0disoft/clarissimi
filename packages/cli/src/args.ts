import { CLI_GLOBAL_FLAGS, findCliCommandSpec, type CliFlagSpec } from "./command-spec.js";

export interface ParsedArgs {
  readonly command?: string;
  readonly flags: ReadonlyMap<string, string | true | readonly string[]>;
  readonly positionals: readonly string[];
}

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliUsageError";
  }
}

export function parseArgs(argv: readonly string[]): ParsedArgs {
  const [first, ...remaining] = argv;
  const hasCommand = first !== undefined && !first.startsWith("--");
  const command = hasCommand ? first : undefined;
  const tokens = hasCommand ? remaining : argv;
  const specs: readonly CliFlagSpec[] =
    command === undefined ? CLI_GLOBAL_FLAGS : (findCliCommandSpec(command)?.flags ?? []);
  const booleanFlags = new Set(
    specs.filter((spec) => spec.valueLabel === undefined).map((spec) => spec.name),
  );
  const repeatableFlags = new Set(specs.filter((spec) => spec.repeatable).map((spec) => spec.name));
  const flags = new Map<string, string | true | string[]>();
  const positionals: string[] = [];

  function setFlag(name: string, value: string | true): void {
    const existing = flags.get(name);
    if (repeatableFlags.has(name)) {
      const item = requireStringValue(name, value);
      if (Array.isArray(existing)) existing.push(item);
      else flags.set(name, [item]);
      return;
    }
    if (existing !== undefined) throw new CliUsageError(`--${name} cannot be repeated.`);
    flags.set(name, value);
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === undefined) {
      continue;
    }

    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const flag = token.slice(2);
    if (flag.length === 0) {
      throw new CliUsageError("Flag name cannot be empty.");
    }

    const equalsIndex = flag.indexOf("=");
    if (equalsIndex >= 0) {
      const name = flag.slice(0, equalsIndex);
      if (name.length === 0) {
        throw new CliUsageError("Flag name cannot be empty.");
      }
      setFlag(name, flag.slice(equalsIndex + 1));
      continue;
    }

    if (booleanFlags.has(flag)) {
      setFlag(flag, true);
      continue;
    }

    const next = tokens[index + 1];
    if (next !== undefined && !next.startsWith("--")) {
      setFlag(flag, next);
      index += 1;
      continue;
    }

    setFlag(flag, true);
  }

  return {
    ...(command === undefined ? {} : { command }),
    flags,
    positionals,
  };
}

export function getStringFlag(
  args: ParsedArgs,
  name: string,
  fallback?: string,
): string | undefined {
  const value = args.flags.get(name);
  return value === undefined ? fallback : requireStringValue(name, value);
}

export function getRepeatedStringFlag(args: ParsedArgs, name: string): readonly string[] {
  const value = args.flags.get(name);
  return Array.isArray(value) ? value : [];
}

function requireStringValue(name: string, value: string | true | readonly string[]): string {
  if (typeof value !== "string") {
    throw new CliUsageError(`--${name} requires a value.`);
  }

  if (value.trim().length === 0) {
    throw new CliUsageError(`--${name} cannot be empty.`);
  }

  return value;
}

export function getBooleanFlag(args: ParsedArgs, name: string): boolean {
  const value = args.flags.get(name);
  if (value === undefined) {
    return false;
  }

  if (value !== true) {
    throw new CliUsageError(`--${name} does not accept a value.`);
  }

  return true;
}
