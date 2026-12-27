{
  description = "TypeSpec emitter for Python";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
  };

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # Only the files the build reads are in the source, so an edit to the flake or to the Python runtime does
      # not rebuild the emitter.
      emitterSrc = nixpkgs.lib.fileset.toSource {
        root = ./.;
        fileset = nixpkgs.lib.fileset.unions [
          ./package.json
          ./package-lock.json
          ./tsconfig.json
          ./lib
          ./src
          ./test
        ];
      };

      # The emitter, `bin/tsp`: the TypeSpec compiler from the package's own dependencies, which loads the emitter
      # from `lib/` and `dist/`.
      emitterFor =
        pkgs:
        pkgs.buildNpmPackage {
          pname = "typespec-python";
          version = "0.1.0";
          src = emitterSrc;

          npmDepsHash = "sha256-cKBeQ9W6OJd8C3YX7Vfz+gLr+Dovibay7ukZR5F4CIE=";

          buildPhase = ''
            runHook preBuild
            npx tsc -p .
            runHook postBuild
          '';

          dontNpmPrune = true;

          nativeBuildInputs = [ pkgs.makeWrapper ];

          postInstall = ''
            makeWrapper ${pkgs.lib.getExe pkgs.nodejs} $out/bin/tsp \
              --add-flags $out/lib/node_modules/typespec-python/node_modules/@typespec/compiler/cmd/tsp.js
          '';
        };

      # The runtime of generated HTTP clients, `python/`, as a package of the given Python package set. It needs
      # Python 3.13 or later. Its unit tests run as the package's check.
      runtimeFor =
        pythonPackages:
        let
          # The repository layout the tests need: `python/`, and `src/collect/inherited-names.json`, which
          # the generator reads too.
          src = nixpkgs.lib.fileset.toSource {
            root = ./.;
            fileset = nixpkgs.lib.fileset.unions [
              ./python
              ./src/collect/inherited-names.json
            ];
          };
        in
        pythonPackages.buildPythonPackage {
          pname = "typespec-python-runtime";
          version = "0.1.0";
          pyproject = true;
          inherit src;
          sourceRoot = "${src.name}/python";
          build-system = [ pythonPackages.setuptools ];
          dependencies = [ pythonPackages.httpx ];
          nativeCheckInputs = [ pythonPackages.unittestCheckHook ];
          unittestFlags = [
            "-s"
            "tests"
          ];
          pythonImportsCheck = [ "typespec_python.http" ];
        };

      # The documentation. Its top level holds only directories, one per part of it:
      #   readme/   - `README.md` rendered as `index.html`
      #   runtime/  - the API reference of `typespec_python`, from its docstrings, by pdoc
      docsFor =
        pkgs:
        pkgs.runCommand "typespec-python-docs"
          {
            nativeBuildInputs = [
              pkgs.pandoc
              (pkgs.python313.withPackages (ps: [
                ps.httpx
                ps.pdoc
              ]))
            ];
          }
          ''
            mkdir -p $out/readme
            pandoc --standalone --from gfm --metadata title=typespec-python ${./README.md} --output $out/readme/index.html

            PYTHONDONTWRITEBYTECODE=1 PYTHONPATH=${./python} pdoc --output-directory $out/runtime typespec_python
          '';

      # The runtime as an overlay of a Python package set, so `packageOverrides` adds
      # `typespec-python-runtime` to that set, built from the set's own packages.
      pythonOverlay = final: _: {
        typespec-python-runtime = runtimeFor final;
      };
    in
    {
      # `typespec-python.lib.runtimeFor pkgs.python315Packages` builds the runtime for another Python.
      lib = { inherit runtimeFor; };

      # `packageOverrides = typespec-python.overlays.python` adds the runtime to a Python package set.
      overlays.python = pythonOverlay;

      packages = forAllSystems (pkgs: {
        typespec-python = emitterFor pkgs;
        typespec-python-runtime = runtimeFor pkgs.python313Packages;
        docs = docsFor pkgs;
      });

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.nodejs_22

            # Python 3.13 with the checkers `npm run test:py` runs over the generated modules. A type parameter
            # default, `class Page[T = str]`, needs 3.13; the rest of the output runs on 3.12.
            pkgs.python313
            pkgs.ty
            # The runtime of generated HTTP clients, `python/typespec_python/http.py`.
            pkgs.python313Packages.httpx
            pkgs.ruff
          ];
        };
      });
    };
}
