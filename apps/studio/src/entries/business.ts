/**
 * What the business track adds to the shared places. Shapes and rules: types.ts. All of it is for
 * working with others, so it is only there where a server reaches them.
 */

import { Link, MessageCircle, MessageCirclePlus, UsersRound } from "lucide-react";
import { lazy } from "react";
import { reachesOthers } from "../api/server.ts";
import { CommentsBadge } from "../comments/CommentsBadge.tsx";
import { writeComment } from "../comments/talk.ts";
import { reportError } from "../engine/errors.ts";
import type { TrackEntry } from "./types.ts";

export const business: TrackEntry = {
  commands: [
    {
      id: "comment",
      label: "Comment…",
      icon: MessageCirclePlus,
      menu: "insert",
      group: "Team",
      in: "both",
      shown: reachesOthers,
      run: writeComment,
    },
    {
      id: "share-team",
      label: "Share with your team…",
      icon: Link,
      menu: "file",
      group: "Team",
      in: "both",
      shown: reachesOthers,
      run: (store) => store.getState().openPanel("share"),
    },
  ],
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
      id: "comments",
      title: "Comments",
      icon: MessageCircle,
      Component: lazy(() => import("../comments/CommentsPanel.tsx")),
      badge: CommentsBadge,
      // Its own drawer, which also opens over a film.
      full: true,
      film: true,
      shown: reachesOthers,
    },
    {
      id: "share",
      title: "Share",
      icon: UsersRound,
      Component: lazy(() => import("../business/projects/ShareProject.tsx")),
      full: true,
      film: true,
      shown: reachesOthers,
    },
    {
      id: "film-comment",
      title: "Comment",
      Component: lazy(() => import("../business/reviews/FilmCommentDialog.tsx")),
      full: true,
      film: true,
      shown: reachesOthers,
      quiet: true,
    },
  ],
};
