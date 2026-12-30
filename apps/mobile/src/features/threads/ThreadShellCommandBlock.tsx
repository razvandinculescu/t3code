import { withVisibleControlCharacters } from "@t3tools/client-runtime/work-log/command-label";
import { memo, useMemo } from "react";
import { Text as NativeText } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { useAppearancePreferences } from "../settings/appearance/AppearancePreferencesProvider";
import { useAtomValue } from "@effect/atom-react";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type { HighlightScheme } from "../../lib/highlights";
import { highlightShellCommand } from "./shellCommandHighlight";

class CommandHighlightRequest extends Data.Class<{
  readonly code: string;
  readonly theme: HighlightScheme;
}> {}
class CommandHighlightError extends Schema.TaggedError<CommandHighlightError>()(
  "CommandHighlightError",
  {
    cause: Schema.Unknown,
  },
) {}
const shellCommandHighlightAtom = Atom.family((request: CommandHighlightRequest) =>
  Atom.make(
    Effect.tryPromise({
      try: () => highlightShellCommand(request),
      catch: (cause) => new CommandHighlightError({ cause }),
    }),
  ).pipe(Atom.setIdleTTL(5 * 60_000)),
);

/** Keys lines and tokens by their position in the command, and gives each line its original ending. */
function positionedLines<Token extends { readonly content: string }>(
  code: string,
  lines: ReadonlyArray<ReadonlyArray<Token>>,
) {
  const endings = code.match(/\r?\n/gu) ?? [];
  let offset = 0;
  return lines.map((line, index) => {
    const lineOffset = offset;
    const tokens = line.map((token) => {
      const tokenOffset = offset;
      offset += token.content.length;
      return { offset: tokenOffset, token };
    });
    const ending = endings[index] ?? "";
    offset += ending.length;
    return { offset: lineOffset, tokens, ending };
  });
}

/** Mounted only for expanded commands; results reuse the bounded highlight cache. */
export const ThreadShellCommandBlock = memo(function ThreadShellCommandBlock(props: {
  readonly command: string;
}) {
  const { themeAppearance } = useAppearancePreferences();
  const code = useMemo(() => withVisibleControlCharacters(props.command.trim()), [props.command]);
  const atom = useMemo(
    () => shellCommandHighlightAtom(new CommandHighlightRequest({ code, theme: themeAppearance })),
    [code, themeAppearance],
  );
  const result = useAtomValue(atom);
  const highlighted = AsyncResult.isSuccess(result) ? result.value : null;
  return (
    <AppText selectable className="font-mono text-2xs leading-normal text-foreground">
      {highlighted
        ? positionedLines(code, highlighted).map((line) => (
            <NativeText key={line.offset}>
              {line.tokens.map(({ offset, token }) => {
                const fontStyle = token.fontStyle ?? 0;
                return (
                  <NativeText
                    key={offset}
                    style={{
                      ...(token.color ? { color: token.color } : {}),
                      fontStyle: fontStyle & 1 ? "italic" : "normal",
                      fontWeight: fontStyle & 2 ? "700" : "400",
                      textDecorationLine: fontStyle & 4 ? "underline" : "none",
                    }}
                  >
                    {token.content}
                  </NativeText>
                );
              })}
              {line.ending}
            </NativeText>
          ))
        : code}
    </AppText>
  );
});
