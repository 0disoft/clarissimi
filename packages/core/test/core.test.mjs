import assert from "node:assert/strict";
import test from "node:test";

import {
  EvidencePreparationError,
  PROVIDER_EVIDENCE_LIMITS,
  canPublishAssessment,
  checkDraftApprovalSnapshot,
  checkExternalDraftApproval,
  createDraftApprovalSnapshot,
  findUnsafeRepositoryAssessmentFields,
  prepareEvidenceExcerpt,
  prepareEvidenceForProvider,
} from "../dist/index.js";
import { ASSESSMENT_SCHEMA_VERSION, REDACTION_PLACEHOLDER } from "./support.mjs";

test("excerpt truncation keeps complete Unicode characters within the limit", () => {
  const emoji = "\u{1F600}";
  const prefix = "a".repeat(1996);
  assert.equal(prepareEvidenceExcerpt(prefix + emoji + "more").excerpt, prefix + "...");
  assert.equal(prepareEvidenceExcerpt("a" + emoji + "more", 6).excerpt, "a" + emoji + "...");
  assert.equal(prepareEvidenceExcerpt(emoji + "ab", 3).excerpt, "...");
});

const source = {
  repository: "example/project",
  event: "merged_pull_request",
  pullRequestNumber: 42,
  mergedAt: "2026-07-08T00:00:00.000Z",
};

for (const label of ["ENCRYPTED PRIVATE KEY", "PGP PRIVATE KEY BLOCK"]) {
  test(`${label} is masked before provider preparation and excerpt truncation`, () => {
    const block = `-----BEGIN ${label}-----\n${"synthetic-key-material".repeat(200)}\n-----END ${label}-----`;
    const evidence = prepareEvidenceForProvider({
      source,
      items: [
        {
          kind: "pull_request",
          id: "PR-42",
          title: block,
          text: block,
          metadata: { note: block },
          ...prepareEvidenceExcerpt(block, 32),
        },
      ],
    });
    const item = evidence.items[0];
    assert.equal(item.title, REDACTION_PLACEHOLDER);
    assert.equal(item.text, REDACTION_PLACEHOLDER);
    assert.equal(item.excerpt, REDACTION_PLACEHOLDER);
    assert.deepEqual(item.metadata, { note: REDACTION_PLACEHOLDER });
    assert.equal(evidence.redactionReport.occurrences.length, 4);
    assert.equal(JSON.stringify(evidence).includes("synthetic-key-material"), false);
    const issues = findUnsafeRepositoryAssessmentFields({
      ...validAssessment(),
      evidenceSummary: block,
    });
    assert.ok(
      issues.some(
        (issue) => issue.path === "$.evidenceSummary" && issue.code === "unsafe_repository_text",
      ),
    );
  });
}

function validAssessment(status = "approved") {
  return {
    schemaVersion: ASSESSMENT_SCHEMA_VERSION,
    contributor: {
      platform: "github",
      id: "123456",
      login: "octocat",
      profileUrl: "https://github.com/octocat",
    },
    contributionType: "test",
    affectedArea: "parser regression coverage",
    impactLevel: "medium",
    evidenceSummary: "Added a regression test for a parser crash.",
    evidenceRefs: [
      {
        kind: "pull_request",
        id: "PR-42",
        url: "https://github.com/example/project/pull/42",
        title: "Add parser regression coverage",
      },
    ],
    suggestedBadge: "Regression Shield",
    publicRecognitionText: "Added regression coverage for the parser crash.",
    confidence: 0.82,
    maintainerApprovalStatus: status,
    source,
  };
}

test("approval snapshot binds the draft content independently of JSON key order", () => {
  const draft = validAssessment("draft");
  const snapshot = createDraftApprovalSnapshot(draft, "2026-09-29T00:00:00.000Z");
  const approved = {
    ...draft,
    maintainerApprovalStatus: "approved",
    approvalSnapshot: snapshot,
  };
  assert.match(snapshot.contentSha256, /^[0-9a-f]{64}$/);
  assert.equal(checkDraftApprovalSnapshot(approved), "valid");
  assert.equal(
    checkDraftApprovalSnapshot(Object.fromEntries(Object.entries(approved).reverse())),
    "valid",
  );
  assert.equal(
    checkDraftApprovalSnapshot({
      ...approved,
      publicRecognitionText: "A different recognition after approval.",
    }),
    "mismatch",
  );
  assert.equal(checkDraftApprovalSnapshot({ ...approved, approvalSnapshot: undefined }), "missing");
  assert.equal(
    checkDraftApprovalSnapshot({ ...draft, maintainerApprovalStatus: "auto_approved" }),
    "not_required",
  );
  assert.equal(checkExternalDraftApproval(approved), "valid");
  assert.equal(checkExternalDraftApproval(draft), "not_required");
  assert.equal(
    checkExternalDraftApproval({ ...draft, maintainerApprovalStatus: "auto_approved" }),
    "auto_approval_unconfigured",
  );
});

test("approval snapshots bind claim evidence links as well as public prose", () => {
  const draft = validAssessment("draft");
  const linkedDraft = {
    ...draft,
    claimEvidenceLinks: [
      { field: "evidenceSummary", text: draft.evidenceSummary, evidenceRefIndexes: [0] },
      {
        field: "publicRecognitionText",
        text: draft.publicRecognitionText,
        evidenceRefIndexes: [0],
      },
    ],
  };
  const approved = {
    ...linkedDraft,
    maintainerApprovalStatus: "approved",
    approvalSnapshot: createDraftApprovalSnapshot(linkedDraft, "2026-09-29T00:00:00.000Z"),
  };
  assert.equal(checkDraftApprovalSnapshot(approved), "valid");
  assert.equal(
    checkDraftApprovalSnapshot({
      ...approved,
      claimEvidenceLinks: [
        { ...linkedDraft.claimEvidenceLinks[0], evidenceRefIndexes: [1] },
        linkedDraft.claimEvidenceLinks[1],
      ],
    }),
    "mismatch",
  );
});

test("repository safety rejects visible secrets without putting values in diagnostics", () => {
  const syntheticToken = `ghp_${"a".repeat(20)}`;
  const assessment = validAssessment();
  const issues = findUnsafeRepositoryAssessmentFields({
    ...assessment,
    affectedArea: "See https://example.invalid/docs?access%5Ftoken=short",
    publicRecognitionText: `Recognized with ${syntheticToken}.`,
    evidenceRefs: [
      {
        ...assessment.evidenceRefs[0],
        url: "https://github.com/example/project/pull/42?access%5Ftoken=encoded-value",
      },
    ],
  });

  assert.deepEqual(
    issues.map(({ path, code }) => ({ path, code })),
    [
      { path: "$.affectedArea", code: "unsafe_url_parameter" },
      { path: "$.publicRecognitionText", code: "unsafe_repository_text" },
      { path: "$.evidenceRefs[].url", code: "unsafe_url_parameter" },
    ],
  );
  assert.equal(JSON.stringify(issues).includes(syntheticToken), false);
  const fragmentIssues = findUnsafeRepositoryAssessmentFields({
    ...assessment,
    contributor: {
      ...assessment.contributor,
      profileUrl: "https://github.com/octocat#/profile?access_token=short",
    },
  });
  assert.deepEqual(
    fragmentIssues.map(({ path, code }) => ({ path, code })),
    [{ path: "$.contributor.profileUrl", code: "unsafe_url_parameter" }],
  );
  assert.deepEqual(findUnsafeRepositoryAssessmentFields(assessment), []);
});

test("repository safety rejects nested URL encoding of secret names and values", () => {
  const assessment = validAssessment();
  const syntheticToken = `ghp_${"a".repeat(20)}`;
  const encodedToken = [...syntheticToken]
    .map((character) => `%${character.codePointAt(0).toString(16).padStart(2, "0")}`)
    .join("");
  const twiceEncodedToken = encodeURIComponent(encodedToken);
  const issues = findUnsafeRepositoryAssessmentFields({
    ...assessment,
    affectedArea: "See https://example.invalid/docs?access%255Ftoken=short",
    evidenceRefs: [
      {
        ...assessment.evidenceRefs[0],
        url: `https://example.invalid/proof?reference=${twiceEncodedToken}`,
      },
    ],
  });

  assert.deepEqual(
    issues.map(({ path, code }) => ({ path, code })),
    [
      { path: "$.affectedArea", code: "unsafe_url_parameter" },
      { path: "$.evidenceRefs[].url", code: "unsafe_repository_text" },
    ],
  );
  assert.equal(JSON.stringify(issues).includes(syntheticToken), false);
});

test("repository safety rejects camel-case credentials and signed URL parameters", () => {
  const assessment = validAssessment();
  for (const name of [
    "clientSecret",
    "refreshToken",
    "xAmzSignature",
    "xAmzCredential",
    "sessionId",
  ]) {
    const issues = findUnsafeRepositoryAssessmentFields({
      ...assessment,
      evidenceRefs: [
        {
          ...assessment.evidenceRefs[0],
          url: `https://example.invalid/proof?${name}=synthetic-value`,
        },
      ],
    });
    assert.deepEqual(
      issues.map(({ path, code }) => ({ path, code })),
      [{ path: "$.evidenceRefs[].url", code: "unsafe_url_parameter" }],
      name,
    );
    assert.equal(JSON.stringify(issues).includes("synthetic-value"), false);
  }
  assert.deepEqual(
    findUnsafeRepositoryAssessmentFields({
      ...assessment,
      evidenceRefs: [
        {
          ...assessment.evidenceRefs[0],
          url: "https://example.invalid/proof?referenceId=synthetic-value",
        },
      ],
    }),
    [],
  );
});

test("prepares provider evidence by redacting all text-bearing fields", () => {
  const address = `contributor@${["example", "invalid"].join(".")}`;
  const keyName = ["OPENAI", "API", "KEY"].join("_");
  const prepared = prepareEvidenceForProvider({
    source,
    items: [
      {
        kind: "pull_request",
        id: "PR-42",
        url: "https://github.com/example/project/pull/42",
        title: `Reported by ${address}`,
        excerpt: `${keyName}=synthetic-value`,
        metadata: {
          authorEmail: address,
        },
      },
    ],
  });

  assert.equal(prepared.redactionReport.changed, true);
  assert.equal(prepared.items[0].title, `Reported by ${REDACTION_PLACEHOLDER}`);
  assert.equal(prepared.items[0].excerpt, REDACTION_PLACEHOLDER);
  assert.deepEqual(prepared.items[0].metadata, {
    authorEmail: REDACTION_PLACEHOLDER,
  });
  assert.equal(prepared.evidenceRefs[0].title, `Reported by ${REDACTION_PLACEHOLDER}`);
  assert.equal(prepared.evidenceRefs[0].excerpt, REDACTION_PLACEHOLDER);
});

test("authorization credentials cannot escape through provider fields or repository-visible prose", () => {
  const marker = "non-credential-marker";
  for (const value of [
    ...["Basic", "Bearer", "Negotiate", "Token", "OAuth", "DPoP"].map(
      (scheme) => `${scheme} ${marker}`,
    ),
    `Digest username="${marker}", response="${marker}"`,
    `AWS4-HMAC-SHA256 Credential=${marker}/scope, Signature=${marker}`,
  ]) {
    const header = `Authorization: ${value}`;
    const prepared = prepareEvidenceForProvider({
      source,
      items: [
        {
          kind: "file",
          id: "src/request.ts",
          title: header,
          text: header,
          metadata: { note: header },
          ...prepareEvidenceExcerpt(header, 20),
        },
      ],
    });
    const item = prepared.items[0];
    assert.equal(item.title, REDACTION_PLACEHOLDER);
    assert.equal(item.text, REDACTION_PLACEHOLDER);
    assert.equal(item.excerpt, REDACTION_PLACEHOLDER);
    assert.deepEqual(item.metadata, { note: REDACTION_PLACEHOLDER });
    assert.equal(JSON.stringify(prepared).includes(marker), false);
    assert.ok(
      findUnsafeRepositoryAssessmentFields({ ...validAssessment(), evidenceSummary: header }).some(
        (issue) => issue.code === "unsafe_repository_text",
      ),
    );
  }
});

test("escaped credential suffixes cannot escape through prepared evidence", () => {
  const value = 'non-credential-prefix"non-credential-suffix';
  for (const assignment of [
    JSON.stringify({ password: value }),
    `API_KEY=${JSON.stringify(value)}`,
    JSON.stringify({ Authorization: `Bearer ${value}` }),
  ]) {
    const prepared = prepareEvidenceForProvider({
      source,
      items: [
        {
          kind: "file",
          id: "src/config.ts",
          title: assignment,
          text: assignment,
          metadata: { note: assignment },
          ...prepareEvidenceExcerpt(assignment, 24),
        },
      ],
    });
    const serialized = JSON.stringify(prepared);
    assert.equal(serialized.includes("non-credential-prefix"), false);
    assert.equal(serialized.includes("non-credential-suffix"), false);
    assert.ok(
      findUnsafeRepositoryAssessmentFields({
        ...validAssessment(),
        evidenceSummary: assignment,
      }).some((issue) => issue.code === "unsafe_repository_text"),
    );
  }
});

test("URL userinfo cannot escape provider preparation or public structural fields", () => {
  const marker = "non-credential-marker";
  for (const scheme of ["https", "postgresql", "redis", "mongodb+srv"]) {
    const url = `${scheme}://app:${marker}@db:1234/store`;
    const prepared = prepareEvidenceForProvider({
      source,
      items: [
        {
          kind: "file",
          id: "src/config.ts",
          title: url,
          text: url,
          metadata: { note: url },
          ...prepareEvidenceExcerpt(url, 40),
        },
      ],
    });
    assert.equal(JSON.stringify(prepared).includes(marker), false);
    assert.ok(
      findUnsafeRepositoryAssessmentFields({ ...validAssessment(), evidenceSummary: url }).some(
        (issue) => issue.code === "unsafe_repository_text",
      ),
    );
    for (const item of [
      { kind: "file", id: url },
      { kind: "file", id: "src/config.ts", url },
    ]) {
      assert.throws(
        () => prepareEvidenceForProvider({ source, items: [item] }),
        (error) =>
          error instanceof EvidencePreparationError && error.code === "unsafe_structural_field",
      );
    }
  }
});

test("later cookie components cannot escape provider preparation or public text checks", () => {
  const marker = "non-credential-marker";
  for (const header of [
    `Cookie: theme=light; session=${marker}`,
    `Cookie: theme="dark mode"; session=${marker}`,
    `Set-Cookie: theme=light; session=${marker}; HttpOnly`,
    `Cookie: a=b; s=${marker}`,
  ]) {
    const prepared = prepareEvidenceForProvider({
      source,
      items: [
        {
          kind: "file",
          id: "src/request.ts",
          title: header,
          text: header,
          metadata: { note: header },
          ...prepareEvidenceExcerpt(header, 20),
        },
      ],
    });
    const item = prepared.items[0];
    assert.equal(item.title, REDACTION_PLACEHOLDER);
    assert.equal(item.text, REDACTION_PLACEHOLDER);
    assert.equal(item.excerpt, REDACTION_PLACEHOLDER);
    assert.deepEqual(item.metadata, { note: REDACTION_PLACEHOLDER });
    assert.equal(JSON.stringify(prepared).includes(marker), false);
    assert.ok(
      findUnsafeRepositoryAssessmentFields({ ...validAssessment(), evidenceSummary: header }).some(
        (issue) => issue.code === "unsafe_repository_text",
      ),
    );
  }
});

test("quoted JSON credentials cannot escape through evidence text or references", () => {
  const marker = "synthetic-quoted-json-value";
  const prepared = prepareEvidenceForProvider({
    source,
    items: [{ kind: "file", id: "config.json", text: JSON.stringify({ api_key: marker }) }],
  });
  assert.equal(prepared.items[0].text, `{${REDACTION_PLACEHOLDER}}`);
  assert.equal(prepared.evidenceRefs[0].excerpt, `{${REDACTION_PLACEHOLDER}}`);
  assert.equal(prepared.redactionReport.occurrences[0].kind, "generic_secret_assignment");
  assert.equal(JSON.stringify(prepared).includes(marker), false);
});

test("keeps provider evidence source and item identity intact", () => {
  const prepared = prepareEvidenceForProvider({
    source,
    items: [
      {
        kind: "test",
        id: "tests/parser.test.ts",
        title: "Parser regression test",
        text: "Added regression coverage for nested input.",
      },
    ],
  });

  assert.deepEqual(prepared.source, source);
  assert.equal(prepared.items[0].kind, "test");
  assert.equal(prepared.items[0].id, "tests/parser.test.ts");
  assert.equal(prepared.redactionReport.changed, false);
});

test("fine-grained GitHub credentials cannot escape through prepared evidence or references", () => {
  const syntheticToken = `github_pat_${"a".repeat(22)}_${"b".repeat(59)}`;
  const prepared = prepareEvidenceForProvider({
    source,
    items: [
      {
        kind: "pull_request",
        id: "PR-42",
        title: `Reported with ${syntheticToken}`,
        excerpt: `Used ${syntheticToken}`,
        metadata: { note: syntheticToken },
      },
    ],
  });
  assert.equal(JSON.stringify(prepared).includes(syntheticToken), false);
  assert.equal(prepared.redactionReport.occurrences.length, 3);
  assert.equal(prepared.items[0].title, `Reported with ${REDACTION_PLACEHOLDER}`);
  assert.equal(prepared.evidenceRefs[0].excerpt, `Used ${REDACTION_PLACEHOLDER}`);
});

test("rejects prepared evidence above the item budget", () => {
  assert.throws(
    () =>
      prepareEvidenceForProvider({
        source,
        items: Array.from({ length: PROVIDER_EVIDENCE_LIMITS.maxItems + 1 }, (_, index) => ({
          kind: "file",
          id: `src/file-${index}.ts`,
        })),
      }),
    (error) => error instanceof EvidencePreparationError && error.code === "evidence_item_limit",
  );
});

test("rejects prepared evidence above the aggregate UTF-8 byte budget", () => {
  assert.throws(
    () =>
      prepareEvidenceForProvider({
        source,
        items: [
          {
            kind: "file",
            id: "src/large.ts",
            metadata: { content: "x".repeat(PROVIDER_EVIDENCE_LIMITS.maxUtf8Bytes) },
          },
        ],
      }),
    (error) => error instanceof EvidencePreparationError && error.code === "evidence_bytes_limit",
  );
});

test("fails closed when evidence identity fields contain secret-bearing assignments", () => {
  for (const item of [
    { kind: "file", id: '"API_KEY=synthetic-secret-value"' },
    {
      kind: "file",
      id: "src/safe.ts",
      url: "https://example.invalid/evidence?token=synthetic-secret-value",
    },
  ]) {
    assert.throws(
      () => prepareEvidenceForProvider({ source, items: [item] }),
      (error) =>
        error instanceof EvidencePreparationError && error.code === "unsafe_structural_field",
    );
  }
});

test("allows approved assessments to become public records", () => {
  const result = canPublishAssessment(validAssessment("approved"));

  assert.equal(result.ok, true);
  assert.equal(result.value.assessment.maintainerApprovalStatus, "approved");
});

test("allows explicitly auto-approved assessments to become public records", () => {
  const result = canPublishAssessment(validAssessment("auto_approved"));

  assert.equal(result.ok, true);
  assert.equal(result.value.assessment.maintainerApprovalStatus, "auto_approved");
});

test("rejects draft assessments from public publication", () => {
  const result = canPublishAssessment(validAssessment("draft"));

  assert.equal(result.ok, false);
  assert.equal(result.issues[0].code, "not_approved");
});

test("rejects structurally invalid assessments before approval checks", () => {
  const result = canPublishAssessment({
    ...validAssessment("approved"),
    confidence: 2,
  });

  assert.equal(result.ok, false);
  assert.equal(
    result.issues.some((issue) => issue.code === "out_of_range"),
    true,
  );
});
