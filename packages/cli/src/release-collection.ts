import type { LiveGitHubClient } from "@clarissimi/github";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { createCandidateGitHubClient } from "./candidate-discovery.js";
import type { CliIo } from "./io.js";
import { writeOutput } from "./output.js";

export type ReleaseCollection = ReturnType<typeof createReleaseCollection>;

export function createReleaseCollection(io: CliIo, args: ParsedArgs) {
  const flag = getStringFlag(args, "concurrency");
  if (flag !== undefined && !/^[1-6]$/.test(flag))
    throw new CliUsageError("--concurrency must be an integer from 1 to 6.");
  const width = Number(flag ?? 1);
  const stats = getBooleanFlag(args, "stats");
  const start = performance.now();
  let requests = 0;
  let reusedIssues = 0;
  const raw = createCandidateGitHubClient({
    ...io,
    fetch(input, init) {
      requests++;
      return (io.fetch ?? fetch)(input, init);
    },
  });
  const limit = readLimiter(Number(flag ?? 3));
  const client: LiveGitHubClient = {
    ...raw,
    getPullRequest: limit(raw.getPullRequest.bind(raw)),
    listPullRequestReviewComments: limit(raw.listPullRequestReviewComments.bind(raw)),
    ...(raw.listPullRequestReviews && {
      listPullRequestReviews: limit(raw.listPullRequestReviews.bind(raw)),
    }),
    ...(raw.getIssue && {
      getIssue: sharePublicIssues(limit(raw.getIssue.bind(raw)), () => {
        reusedIssues++;
      }),
    }),
  };
  return {
    client,
    async *orderedReads<T>(numbers: readonly number[], read: (number: number) => Promise<T>) {
      const queue = numbers.values();
      const pending = new Map<number, Promise<[PromiseSettledResult<T>]>>();
      try {
        for (const number of numbers) {
          while (pending.size < width) {
            const next = queue.next();
            if (next.done) break;
            // Observe failures immediately, then surface them in scope order.
            pending.set(next.value, Promise.allSettled([read(next.value)]));
          }
          const task = pending.get(number);
          if (!task) throw new Error("Missing release plan lookup.");
          const [result] = await task;
          if (result.status === "rejected") throw result.reason;
          pending.delete(number);
          yield [number, result.value] as const;
        }
      } finally {
        await Promise.all(pending.values());
      }
    },
    writeOutput(
      output: CliIo,
      options: ParsedArgs,
      report: Record<string, unknown>,
      details: readonly string[],
    ) {
      if (!stats) return writeOutput(output, options, report, details);
      const elapsedMs = Math.round(performance.now() - start);
      writeOutput(output, options, { ...report, stats: { requests, reusedIssues, elapsedMs } }, [
        ...details,
        `GitHub requests: ${requests}, public issue reads reused: ${reusedIssues}, elapsed: ${elapsedMs} ms`,
      ]);
    },
  };
}

// Hold a slot through pagination and response decoding, including nested issue reads.
function readLimiter(max: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return <A extends unknown[], T>(read: (...args: A) => Promise<T>) =>
    async (...args: A) => {
      if (active === max) await new Promise<void>((resolve) => waiting.push(resolve));
      else active++;
      try {
        return await read(...args);
      } finally {
        const next = waiting.shift();
        if (next) next();
        else active--;
      }
    };
}

type IssueRead = NonNullable<LiveGitHubClient["getIssue"]>;

function sharePublicIssues(read: IssueRead, hit: () => void): IssueRead {
  const issues = new Map<string, ReturnType<IssueRead>>();
  let remaining = 8 * 1024 * 1024;
  return (input) => {
    if (!input.publicOnly) return read(input);
    const key = `${input.repository.toLowerCase()}#${input.issueNumber}`;
    const existing = issues.get(key);
    if (existing) {
      hit();
      return existing;
    }
    const task = read(input)
      .then((issue) => {
        const size = Buffer.byteLength(JSON.stringify(issue));
        if (issue.number !== input.issueNumber || size > remaining) issues.delete(key);
        else remaining -= size;
        return issue;
      })
      .catch((error: unknown) => {
        issues.delete(key);
        throw error;
      });
    issues.set(key, task);
    return task;
  };
}
