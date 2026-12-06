const repository = "sample/project";

const githubResponses = new Map([
  [
    "/pulls/42",
    {
      number: 42,
      title: "Clarify parser behavior",
      body: "Closes #7.",
      html_url: `https://github.com/${repository}/pull/42`,
      merged_at: "2026-07-08T00:00:00Z",
      user: { id: 11, login: "author" },
      labels: [],
    },
  ],
  ["/pulls/42/files", [{ filename: "src/parser.ts", status: "modified" }]],
  ["/pulls/42/comments", []],
  ["/pulls/42/reviews", [{ id: 101, state: "APPROVED", user: { id: 22, login: "reviewer" } }]],
  [
    "/issues/7",
    {
      number: 7,
      title: "Parser returns an incorrect token",
      html_url: `https://github.com/${repository}/issues/7`,
      user: { id: 33, login: "reporter" },
    },
  ],
]);

globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  const scope = [repository, "sample/docs"].find((name) =>
    url.pathname.startsWith(`/repos/${name}/`),
  );
  if (url.origin !== "https://api.github.com" || init?.method !== "GET" || scope === undefined)
    throw new Error("Standalone verification permits only fixture GitHub reads.");
  if (
    (process.argv[2] === "recognize-candidates" || process.argv[2] === "release-plan") &&
    url.pathname.endsWith("/files")
  )
    throw new Error("Candidate-only discovery must not request changed files.");
  const response = githubResponses.get(url.pathname.slice(`/repos/${scope}`.length));
  if (response === undefined) throw new Error("Unexpected fixture GitHub route.");
  return Response.json(
    response.html_url === undefined
      ? response
      : {
          ...response,
          html_url: response.html_url.replace(repository, scope),
        },
  );
};
