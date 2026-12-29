/** What the business track adds to the shared places. Shapes and rules: types.ts. */
import { lazy } from "react";
import { reportError } from "../engine/errors.ts";
import type { TrackEntry } from "./types.ts";

export const business: TrackEntry = {
  // What a client said about a film stands on its ruler, and a mark opens the comment.
  marks: [
    {
      id: "review-comments",
      watch(film, show) {
        let stop = () => {};
        let live = true;
        import("../business/reviews/film-marks.ts").then(
          ({ commentMarks }) => {
            if (live) stop = commentMarks.watch(film, show);
          },
          // Offline before its first use: the film works on without the comments.
          (error) => live && reportError(error, "film comments"),
        );
        return () => {
          live = false;
          stop();
        };
      },
    },
  ],
  panels: [
    {
      id: "film-comment",
      title: "Comment",
      Component: lazy(() => import("../business/reviews/FilmCommentDialog.tsx")),
      full: true,
      film: true,
      quiet: true,
    },
  ],
};
