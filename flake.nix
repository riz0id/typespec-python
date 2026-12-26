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
    in
    {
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
