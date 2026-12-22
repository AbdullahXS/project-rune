// openapi-typescript needs the JS compiler API, which TypeScript 7 (native) does not ship.
// Give that one tool its own TypeScript 5; the workspace itself stays on TypeScript 7.
module.exports = {
  hooks: {
    readPackage(pkg) {
      if (pkg.name === "openapi-typescript") {
        delete pkg.peerDependencies?.typescript;
        pkg.dependencies = { ...pkg.dependencies, typescript: "npm:typescript@5.9.3" };
      }
      return pkg;
    },
  },
};
