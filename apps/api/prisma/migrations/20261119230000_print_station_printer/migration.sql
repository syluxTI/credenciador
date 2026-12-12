-- Várias impressoras por computador (QL-820NWB / QL-810W): cada Chrome do atalho é uma estação com a sua impressora;
-- estações com o mesmo nome formam o grupo do computador.
ALTER TABLE "print_stations" ADD COLUMN "printer" VARCHAR(60);
