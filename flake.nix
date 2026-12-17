{
  description = "Pre-order checks for KiCad PCB projects: BOM, Gerber, netlist/ERC-lite and schematic-PCB parity checks";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { self, nixpkgs }:
    let
      forAllSystems = nixpkgs.lib.genAttrs nixpkgs.lib.systems.flakeExposed;
    in
    {
      packages = forAllSystems (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in
        {
          default = pkgs.python3Packages.buildPythonApplication (finalAttrs: {
            pname = "kicad-preflight";
            version = "0.7.1";
            pyproject = true;

            src = pkgs.fetchPypi {
              pname = "kicad_preflight";
              inherit (finalAttrs) version;
              hash = "sha256-f2X1gqIJFMRpBtrsyCzuqaku+b0JHhAbi4Rw3BCNui8=";
            };

            build-system = with pkgs.python3Packages; [ setuptools ];

            pythonImportsCheck = [ "preflight" ];

            doInstallCheck = true;

            installCheckPhase = ''
              runHook preInstallCheck

              $out/bin/kicad-preflight --help > /dev/null

              runHook postInstallCheck
            '';

            meta = {
              description = "Pre-order checks for KiCad PCB projects: BOM, Gerber, netlist/ERC-lite and schematic-PCB parity checks";
              homepage = "https://github.com/RakTikoo/kicad-preflight";
              license = pkgs.lib.licenses.mit;
            };
          });
        }
      );

      apps = forAllSystems (system: {
        default = {
          type = "app";
          program = "${self.packages.${system}.default}/bin/kicad-preflight";
          meta = {
            description = "Pre-order checks for KiCad PCB projects: BOM, Gerber, netlist/ERC-lite and schematic-PCB parity checks";
          };
        };
      });
    };
}
