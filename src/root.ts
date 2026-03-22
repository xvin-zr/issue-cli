import { Effect, FileSystem, Path } from "effect";
import { BusinessError } from "./result.ts";

export const ISSUE_ROOT_DIRECTORY = ".issues";

const statEffect = Effect.fn("root.statEffect")(function* (targetPath: string) {
  const fs = yield* FileSystem.FileSystem;

  return yield* Effect.match(fs.stat(targetPath), {
    onFailure: () => null,
    onSuccess: (stats) => stats,
  });
});

export const initRoot = Effect.fn("root.initRoot")(function* (cwd: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(cwd, ISSUE_ROOT_DIRECTORY);
  const existing = yield* statEffect(root);

  if (existing?.type === "Directory") {
    return yield* BusinessError.makeUnsafe({
      code: "ALREADY_INITIALIZED",
      message: "Issue workspace already initialized.",
      details: { root },
    });
  }

  yield* Effect.mapError(fs.makeDirectory(root, { recursive: false }), (error) =>
    BusinessError.makeUnsafe({
      code: "INTERNAL_ERROR",
      message: "Failed to initialize issue workspace.",
      details: {
        root,
        reason: error.message,
      },
    }),
  );

  return root;
});

export const discoverRoot = Effect.fn("root.discoverRoot")(function* (cwd: string) {
  const path = yield* Path.Path;
  let current = cwd;
  const filesystemRoot = path.parse(cwd).root;

  while (true) {
    const candidate = path.join(current, ISSUE_ROOT_DIRECTORY);
    const candidateStats = yield* statEffect(candidate);

    if (candidateStats?.type === "Directory") {
      return candidate;
    }

    if (current === filesystemRoot) {
      return yield* BusinessError.makeUnsafe({
        code: "ROOT_NOT_FOUND",
        message: "No .issues root found from the current working directory.",
        details: { cwd },
      });
    }

    current = path.dirname(current);
  }
});
