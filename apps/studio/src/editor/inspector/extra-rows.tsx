import {
  LIST_STYLE_POSITION_VALUES,
  LIST_STYLE_TYPE_VALUES,
  OVERFLOW_WRAP_VALUES,
  TEXT_WRAP_VALUES,
  WHITE_SPACE_VALUES,
  WORD_BREAK_VALUES,
} from "@rune/document";
import { EnumRow, opts } from "./fields.tsx";

const flow = (values: readonly string[]) =>
  opts([...values]).map((o) => ({
    ...o,
    label: o.label.charAt(0).toUpperCase() + o.label.slice(1),
  }));

export function TextFlowRows({ list }: { list: boolean }) {
  return (
    <>
      <EnumRow label="Text wrap" prop="textWrap" options={flow(TEXT_WRAP_VALUES)} />
      <EnumRow label="White space" prop="whiteSpace" options={flow(WHITE_SPACE_VALUES)} />
      <EnumRow label="Long words" prop="overflowWrap" options={flow(OVERFLOW_WRAP_VALUES)} />
      <EnumRow label="Word break" prop="wordBreak" options={flow(WORD_BREAK_VALUES)} />
      {list ? (
        <>
          <EnumRow
            label="List marker"
            prop="listStyleType"
            options={flow(LIST_STYLE_TYPE_VALUES)}
          />
          <EnumRow
            label="Marker position"
            prop="listStylePosition"
            options={flow(LIST_STYLE_POSITION_VALUES)}
          />
        </>
      ) : null}
    </>
  );
}
