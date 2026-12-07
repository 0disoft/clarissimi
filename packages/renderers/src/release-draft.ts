const START = "<!-- clarissimi:acknowledgments:start -->";
const END = "<!-- clarissimi:acknowledgments:end -->";
const ACKNOWLEDGMENTS_HEADING = /^ {0,3}#{1,6}[ \t]+Release acknowledgments(?:[ \t]+#+)?[ \t]*$/i;

type Composition =
  | { readonly ok: false; readonly message: string }
  | {
      readonly ok: true;
      readonly body: string;
      readonly operation: "inserted" | "replaced" | "unchanged";
    };

export function composeReleaseDraft(draft: string, section: string): Composition {
  const bom = draft.startsWith("\uFEFF") ? "\uFEFF" : "";
  const body = draft.slice(bom.length);
  const layout = inspectMarkdown(body);
  if (layout.invalidMarkers)
    return {
      ok: false,
      message: "The draft must contain at most one correctly ordered Clarissimi marker pair.",
    };

  const sectionLayout = inspectMarkdown(section);
  if (
    sectionLayout.opening !== undefined ||
    sectionLayout.invalidMarkers ||
    sectionLayout.openBlock
  )
    return {
      ok: false,
      message: "The acknowledgments section contains incomplete Markdown or Clarissimi markers.",
    };
  if (section.length > 0 && layout.unmarkedHeading)
    return {
      ok: false,
      message:
        "The draft already has an unmarked Release acknowledgments heading. Wrap that section in the Clarissimi markers.",
    };

  if (layout.opening !== undefined && layout.closing !== undefined) {
    const { after, newline } = layout.opening;
    const inserted = sectionWithNewlines(section, newline);
    if (body.slice(after, layout.closing) === inserted)
      return { ok: true, body: draft, operation: "unchanged" };
    return {
      ok: true,
      body: bom + body.slice(0, after) + inserted + body.slice(layout.closing),
      operation: "replaced",
    };
  }

  if (section.length === 0) return { ok: true, body: draft, operation: "unchanged" };
  if (layout.openBlock)
    return {
      ok: false,
      message: "Close the draft's open Markdown fence or comment before inserting acknowledgments.",
    };
  const newline = /\r?\n/.exec(body)?.[0] ?? "\n";
  const separator =
    body.length === 0 || /\r?\n[ \t]*\r?\n$/.test(body)
      ? ""
      : body.endsWith("\n")
        ? newline
        : newline.repeat(2);
  return {
    ok: true,
    body:
      draft + separator + START + newline + sectionWithNewlines(section, newline) + END + newline,
    operation: "inserted",
  };
}

function inspectMarkdown(body: string) {
  let opening: { readonly after: number; readonly newline: string } | undefined;
  let closing: number | undefined;
  let invalidMarkers = false;
  let unmarkedHeading = false;
  let fence: string | undefined;
  let comment = false;
  for (const item of body.matchAll(/[^\n]*\n|[^\n]+$/g)) {
    const raw = item[0];
    const newline = raw.endsWith("\r\n") ? "\r\n" : raw.endsWith("\n") ? "\n" : "";
    const line = raw.slice(0, raw.length - newline.length);
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
    if (fence !== undefined) {
      if (marker !== null && marker[1]?.startsWith(fence) && marker[2]?.trim() === "")
        fence = undefined;
      continue;
    }
    if (!comment) {
      if (line === START) {
        if (opening !== undefined) invalidMarkers = true;
        else opening = { after: item.index + raw.length, newline };
        continue;
      }
      if (line === END) {
        if (opening === undefined || closing !== undefined) invalidMarkers = true;
        else closing = item.index;
        continue;
      }
      if (
        marker !== null &&
        marker[1] !== undefined &&
        (marker[1].startsWith("~") || !marker[2]?.includes("\x60"))
      ) {
        fence = marker[1];
        continue;
      }
      if ((opening === undefined || closing !== undefined) && ACKNOWLEDGMENTS_HEADING.test(line))
        unmarkedHeading = true;
    }
    comment = (comment || /^ {0,3}<!--/.test(line)) && !line.includes("-->");
  }
  return {
    opening,
    closing,
    invalidMarkers: invalidMarkers || (opening !== undefined && closing === undefined),
    unmarkedHeading,
    openBlock: fence !== undefined || comment,
  };
}

function sectionWithNewlines(section: string, newline: string): string {
  if (section.length === 0) return "";
  const normalized = section.replace(/\r?\n/g, newline);
  return normalized.endsWith("\n") ? normalized : normalized + newline;
}
