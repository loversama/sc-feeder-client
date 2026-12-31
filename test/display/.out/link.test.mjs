// test/display/link.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import fs2 from "node:fs";
import { createServer as createServer2 } from "node:net";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

// shared/places/generated.ts
var EXTRA_PLACES = [
  { "id": "moraine-base-001", "name": "Moraine Base #001", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-002", "name": "Moraine Base #002", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-003", "name": "Moraine Base #003", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-004", "name": "Moraine Base #004", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-005", "name": "Moraine Base #005", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-006", "name": "Moraine Base #006", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-007", "name": "Moraine Base #007", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-008", "name": "Moraine Base #008", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-009", "name": "Moraine Base #009", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-010", "name": "Moraine Base #010", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-011", "name": "Moraine Base #011", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-012", "name": "Moraine Base #012", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-013", "name": "Moraine Base #013", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-014", "name": "Moraine Base #014", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-015", "name": "Moraine Base #015", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-016", "name": "Moraine Base #016", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-017", "name": "Moraine Base #017", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-018", "name": "Moraine Base #018", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-019", "name": "Moraine Base #019", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-020", "name": "Moraine Base #020", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-021", "name": "Moraine Base #021", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-022", "name": "Moraine Base #022", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-023", "name": "Moraine Base #023", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-024", "name": "Moraine Base #024", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-025", "name": "Moraine Base #025", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-026", "name": "Moraine Base #026", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-027", "name": "Moraine Base #027", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-028", "name": "Moraine Base #028", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-029", "name": "Moraine Base #029", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "moraine-base-030", "name": "Moraine Base #030", "kind": "outpost", "parent": "nyx", "system": "nyx", "designation": "Outlaw base" },
  { "id": "baltz-s-main-site", "name": "Baltz's Main Site", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "barraclough-s-main-site", "name": "Barraclough's Main Site", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "burchard-s-main-site", "name": "Burchard's Main Site", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Survey site", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-center-r1yw67", "name": "Covalex Center R1YW67", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-center-r9cc55", "name": "Covalex Center R9CC55", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-center-w9ig05", "name": "Covalex Center W9IG05", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-complex-c7jn35", "name": "Covalex Complex C7JN35", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-complex-l2eo13", "name": "Covalex Complex L2EO13", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-complex-u3qn17", "name": "Covalex Complex U3QN17", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-hub-g7dd04", "name": "Covalex Hub G7DD04", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-main-site-i2ee57", "name": "Covalex Main Site I2EE57", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "covalex-square-s9ga40", "name": "Covalex Square S9GA40", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "decker-s-central", "name": "Decker's Central", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Survey site", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "dohm-s-complex", "name": "Dohm's Complex", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "martucci-s-main-site", "name": "Martucci's Main Site", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "ortega-s-square", "name": "Ortega's Square", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "rayari-embleton-hub", "name": "Rayari Embleton Hub", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "rayari-fakier-complex", "name": "Rayari Fakier Complex", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "shubin-center-ftk-723", "name": "Shubin Center FTK-723", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Mining base", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "shubin-center-uqe-366", "name": "Shubin Center UQE-366", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Survey site", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "shubin-hub-ebn-082", "name": "Shubin Hub EBN-082", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Mining base", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "shubin-hub-mgb-229", "name": "Shubin Hub MGB-229", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Mining base", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "shubin-operations-sio-397", "name": "Shubin Operations SIO-397", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "souza-s-square", "name": "Souza's Square", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Outpost", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "spooner-s-operations", "name": "Spooner's Operations", "kind": "outpost", "parent": "nyx-i", "system": "nyx", "designation": "Mining base", "blurb": "Placed by the game itself (5.0 Starchitect). It can move or go with a patch." },
  { "id": "derelict-outpost-adir", "name": "Derelict Outpost", "kind": "outpost", "parent": "adir", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "prophet-s-peak", "name": "Prophet's Peak", "kind": "outpost", "parent": "adir", "system": "pyro", "designation": "Outpost" },
  { "id": "bueno-ravine", "name": "Bueno Ravine", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "carver-s-ridge", "name": "Carver's Ridge", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "colonial-bunker-001-bloom", "name": "Colonial Bunker #001", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-002-bloom", "name": "Colonial Bunker #002", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-003-bloom", "name": "Colonial Bunker #003", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-004-bloom", "name": "Colonial Bunker #004", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-005-bloom", "name": "Colonial Bunker #005", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-006-bloom", "name": "Colonial Bunker #006", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-007", "name": "Colonial Bunker #007", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-008", "name": "Colonial Bunker #008", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-009", "name": "Colonial Bunker #009", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-010", "name": "Colonial Bunker #010", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-outpost-001-bloom", "name": "Colonial Outpost #001", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-002-bloom", "name": "Colonial Outpost #002", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-003-bloom", "name": "Colonial Outpost #003", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-004-bloom", "name": "Colonial Outpost #004", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-005-bloom", "name": "Colonial Outpost #005", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-006-bloom", "name": "Colonial Outpost #006", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-007-bloom", "name": "Colonial Outpost #007", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-008-bloom", "name": "Colonial Outpost #008", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-009-bloom", "name": "Colonial Outpost #009", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-010", "name": "Colonial Outpost #010", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-011", "name": "Colonial Outpost #011", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-012", "name": "Colonial Outpost #012", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-013", "name": "Colonial Outpost #013", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-014", "name": "Colonial Outpost #014", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-015-occupied", "name": "Colonial Outpost #015, Occupied", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-016", "name": "Colonial Outpost #016", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-026-occupied", "name": "Derelict Outpost #026 (occupied)", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-027-occupied", "name": "Derelict Outpost #027 (occupied)", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "frigid-knot", "name": "Frigid Knot", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "narena-s-rest", "name": "Narena's Rest", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "prospect-depot", "name": "Prospect Depot", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "shadowfall", "name": "Shadowfall", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "shepherd-s-rest", "name": "Shepherd's Rest", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "the-golden-riviera", "name": "The Golden Riviera", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "the-yard", "name": "The Yard", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Outpost" },
  { "id": "windfall", "name": "Windfall", "kind": "outpost", "parent": "bloom", "system": "pyro", "designation": "Scrapyard" },
  { "id": "derelict-outpost-01", "name": "Derelict Outpost #01", "kind": "outpost", "parent": "fairo", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "feo-canyon-depot", "name": "Feo Canyon Depot", "kind": "outpost", "parent": "fairo", "system": "pyro", "designation": "Outpost" },
  { "id": "derelict-outpost-fuego", "name": "Derelict Outpost", "kind": "outpost", "parent": "fuego", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "ashland", "name": "Ashland", "kind": "outpost", "parent": "ignis", "system": "pyro", "designation": "Outpost" },
  { "id": "derelict-outpost-ignis", "name": "Derelict Outpost", "kind": "outpost", "parent": "ignis", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "kabir-s-post", "name": "Kabir's Post", "kind": "outpost", "parent": "ignis", "system": "pyro", "designation": "Outpost" },
  { "id": "arid-reach", "name": "Arid Reach", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "colonial-bunker-001-monox", "name": "Colonial Bunker #001", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-002-monox", "name": "Colonial Bunker #002", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-005-monox", "name": "Colonial Bunker #005", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-006-monox", "name": "Colonial Bunker #006", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-011", "name": "Colonial Bunker #011", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-016", "name": "Colonial Bunker #016", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-019", "name": "Colonial Bunker #019", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-outpost-xs-001", "name": "Colonial Outpost XS #001", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-002", "name": "Colonial Outpost XS #002", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-003", "name": "Colonial Outpost XS #003", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-004", "name": "Colonial Outpost XS #004", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-008", "name": "Colonial Outpost XS #008", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-017", "name": "Colonial Outpost XS #017", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-021", "name": "Colonial Outpost XS #021", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-023", "name": "Colonial Outpost XS #023", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-xs-026", "name": "Colonial Outpost XS #026", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "jackson-s-swap", "name": "Jackson's Swap", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "last-ditch", "name": "Last Ditch", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "ostler-s-claim", "name": "Ostler's Claim", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-monox", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1228", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1229", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1231", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1235", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1236", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1238", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1239", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1240", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1241", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1242", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1244", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1245", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1246", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1247", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1248", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1249", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1250", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1253", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1254", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1255", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1256", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1257", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1259", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1261", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1263", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1264", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1265", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1267", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-monox-1268", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-monox-1271", "name": "Remote Outpost", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "slowburn-depot", "name": "Slowburn Depot", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "sunset-mesa", "name": "Sunset Mesa", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Scrapyard" },
  { "id": "yang-s-place", "name": "Yang's Place", "kind": "outpost", "parent": "monox", "system": "pyro", "designation": "Outpost" },
  { "id": "rab-alpha", "name": "RAB-ALPHA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-bravo", "name": "RAB-BRAVO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-charlie", "name": "RAB-CHARLIE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-cook", "name": "RAB-COOK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-foxtrot", "name": "RAB-FOXTROT", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-gulf", "name": "RAB-GULF", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-helio", "name": "RAB-HELIO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-ignition", "name": "RAB-IGNITION", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-ion", "name": "RAB-ION", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-jak", "name": "RAB-JAK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-kilo", "name": "RAB-KILO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-lynx", "name": "RAB-LYNX", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-mat", "name": "RAB-MAT", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-november", "name": "RAB-NOVEMBER", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-point", "name": "RAB-POINT", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-quagmire", "name": "RAB-QUAGMIRE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-roth", "name": "RAB-ROTH", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-sierra", "name": "RAB-SIERRA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-tung", "name": "RAB-TUNG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-ultra", "name": "RAB-ULTRA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-victory", "name": "RAB-VICTORY", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-whiskey", "name": "RAB-WHISKEY", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-xeno", "name": "RAB-XENO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-york", "name": "RAB-YORK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rab-zeta", "name": "RAB-ZETA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-alme", "name": "RMB-ALME", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-arid", "name": "RMB-ARID", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-axil", "name": "RMB-AXIL", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-bale", "name": "RMB-BALE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-balm", "name": "RMB-BALM", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-bask", "name": "RMB-BASK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-bors", "name": "RMB-BORS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-buck", "name": "RMB-BUCK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-cedi", "name": "RMB-CEDI", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-cham", "name": "RMB-CHAM", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-crue", "name": "RMB-CRUE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-dari", "name": "RMB-DARI", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-dirk", "name": "RMB-DIRK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-dory", "name": "RMB-DORY", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-dreg", "name": "RMB-DREG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-elms", "name": "RMB-ELMS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-even", "name": "RMB-EVEN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-flag", "name": "RMB-FLAG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-gade", "name": "RMB-GADE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-gray", "name": "RMB-GRAY", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-grex", "name": "RMB-GREX", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-hade", "name": "RMB-HADE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-hark", "name": "RMB-HARK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-helm", "name": "RMB-HELM", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-horn", "name": "RMB-HORN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-howe", "name": "RMB-HOWE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-ikan", "name": "RMB-IKAN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-jade", "name": "RMB-JADE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-jong", "name": "RMB-JONG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-jute", "name": "RMB-JUTE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-kain", "name": "RMB-KAIN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-kelt", "name": "RMB-KELT", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-kiff", "name": "RMB-KIFF", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-knap", "name": "RMB-KNAP", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-kyus", "name": "RMB-KYUS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lanx", "name": "RMB-LANX", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lazo", "name": "RMB-LAZO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lest", "name": "RMB-LEST", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lire", "name": "RMB-LIRE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lown", "name": "RMB-LOWN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lune", "name": "RMB-LUNE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-lyes", "name": "RMB-LYES", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-mage", "name": "RMB-MAGE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-mara", "name": "RMB-MARA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-meff", "name": "RMB-MEFF", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-mosk", "name": "RMB-MOSK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-mugg", "name": "RMB-MUGG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-murk", "name": "RMB-MURK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-myal", "name": "RMB-MYAL", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-nain", "name": "RMB-NAIN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-nary", "name": "RMB-NARY", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-nene", "name": "RMB-NENE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-nigh", "name": "RMB-NIGH", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-nong", "name": "RMB-NONG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-oaks", "name": "RMB-OAKS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-olla", "name": "RMB-OLLA", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-oner", "name": "RMB-ONER", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-oxid", "name": "RMB-OXID", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-pall", "name": "RMB-PALL", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-peke", "name": "RMB-PEKE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-pize", "name": "RMB-PIZE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-plex", "name": "RMB-PLEX", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-puri", "name": "RMB-PURI", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-qins", "name": "RMB-QINS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-raik", "name": "RMB-RAIK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-rawn", "name": "RMB-RAWN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-rigg", "name": "RMB-RIGG", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-rine", "name": "RMB-RINE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-rode", "name": "RMB-RODE", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-saic", "name": "RMB-SAIC", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-seer", "name": "RMB-SEER", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-shew", "name": "RMB-SHEW", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-sijo", "name": "RMB-SIJO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-sowl", "name": "RMB-SOWL", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-spaw", "name": "RMB-SPAW", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-surd", "name": "RMB-SURD", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-tack", "name": "RMB-TACK", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-tian", "name": "RMB-TIAN", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-tigs", "name": "RMB-TIGS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-tyro", "name": "RMB-TYRO", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-umus", "name": "RMB-UMUS", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-verd", "name": "RMB-VERD", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-voes", "name": "RMB-VOES", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-warb", "name": "RMB-WARB", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-yead", "name": "RMB-YEAD", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "rmb-zarf", "name": "RMB-ZARF", "kind": "outpost", "parent": "pyro", "system": "pyro", "designation": "Asteroid base" },
  { "id": "derelict-outpost-001-occupied-pyro-i", "name": "Derelict Outpost #001 (Occupied)", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-001-unoccupied", "name": "Derelict Outpost #001 (Unoccupied)", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-002-occupied", "name": "Derelict Outpost #002 (Occupied)", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "gray-gardens-depot", "name": "Gray Gardens Depot", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-01", "name": "Kopion Lab #01", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-02", "name": "Kopion Lab #02", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-03", "name": "Kopion Lab #03", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-04", "name": "Kopion Lab #04", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-05", "name": "Kopion Lab #05", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "kopion-lab-06", "name": "Kopion Lab #06", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-phoenix-i", "name": "Lazarus Complex Phoenix-I", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-phoenix-ii", "name": "Lazarus Complex Phoenix-II", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-phoenix-iii", "name": "Lazarus Complex Phoenix-III", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-tithonus-i", "name": "Lazarus Complex Tithonus-I", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-tithonus-ii", "name": "Lazarus Complex Tithonus-II", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "lazarus-complex-tithonus-iii", "name": "Lazarus Complex Tithonus-III", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-001", "name": "Remote Outpost #001", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-002", "name": "Remote Outpost #002", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-003", "name": "Remote Outpost #003", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-004", "name": "Remote Outpost #004", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-005", "name": "Remote Outpost #005", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-006", "name": "Remote Outpost #006", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-007", "name": "Remote Outpost #007", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-008", "name": "Remote Outpost #008", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "remote-outpost-009", "name": "Remote Outpost #009", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "rustville", "name": "Rustville", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Scrapyard" },
  { "id": "stag-s-rut", "name": "Stag's Rut", "kind": "outpost", "parent": "pyro-i", "system": "pyro", "designation": "Outpost" },
  { "id": "chawla-s-beach", "name": "Chawla's Beach", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Scrapyard" },
  { "id": "colonial-bunker-001-pyro-iv", "name": "Colonial Bunker #001", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-002-pyro-iv", "name": "Colonial Bunker #002", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-003-pyro-iv", "name": "Colonial Bunker #003", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-004-pyro-iv", "name": "Colonial Bunker #004", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-bunker-005-pyro-iv", "name": "Colonial Bunker #005", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "colonial-outpost-001-pyro-iv", "name": "Colonial Outpost #001", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-002-pyro-iv", "name": "Colonial Outpost #002", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-003-pyro-iv", "name": "Colonial Outpost #003", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-004-pyro-iv", "name": "Colonial Outpost #004", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-005-pyro-iv", "name": "Colonial Outpost #005", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-006-pyro-iv", "name": "Colonial Outpost #006", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-007-pyro-iv", "name": "Colonial Outpost #007", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-008-pyro-iv", "name": "Colonial Outpost #008", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "colonial-outpost-009-pyro-iv", "name": "Colonial Outpost #009", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "derelict-outpost-001-occupied-pyro-iv", "name": "Derelict Outpost #001 (occupied)", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-002-pyro-iv", "name": "Derelict Outpost #002", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-003-unoccupied", "name": "Derelict Outpost #003 (unoccupied)", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-004-unoccupied", "name": "Derelict Outpost #004 (unoccupied)", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-005-pyro-iv", "name": "Derelict Outpost #005", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-006-pyro-iv", "name": "Derelict Outpost #006", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "dinger-s-depot", "name": "Dinger's Depot", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "fallow-field", "name": "Fallow Field", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-i", "name": "Farro Data Center I", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-ii", "name": "Farro Data Center II", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-iii", "name": "Farro Data Center III", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-iv", "name": "Farro Data Center IV", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-ix", "name": "Farro Data Center IX", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-v", "name": "Farro Data Center V", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-vi", "name": "Farro Data Center VI", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-vii", "name": "Farro Data Center VII", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-viii", "name": "Farro Data Center VIII", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "farro-data-center-x", "name": "Farro Data Center X", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "goner-s-deal", "name": "Goner's Deal", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "sacren-s-plot", "name": "Sacren's Plot", "kind": "outpost", "parent": "pyro-iv", "system": "pyro", "designation": "Outpost" },
  { "id": "rab-delta", "name": "RAB-DELTA", "kind": "outpost", "parent": "pyro-v", "system": "pyro", "designation": "Asteroid base", "orbital": true },
  { "id": "rab-echo", "name": "RAB-ECHO", "kind": "outpost", "parent": "pyro-v", "system": "pyro", "designation": "Asteroid base", "orbital": true },
  { "id": "rab-lamda", "name": "RAB-LAMDA", "kind": "outpost", "parent": "pyro-v", "system": "pyro", "designation": "Asteroid base", "orbital": true },
  { "id": "rab-over", "name": "RAB-OVER", "kind": "outpost", "parent": "pyro-v", "system": "pyro", "designation": "Asteroid base", "orbital": true },
  { "id": "blackrock-exchange", "name": "Blackrock Exchange", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "bullock-s-reach", "name": "Bullock's Reach", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "canard-view", "name": "Canard View", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "derelict-outpost-terminus", "name": "Derelict Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-terminus-1189", "name": "Derelict Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-terminus-1190", "name": "Derelict Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-terminus-1193", "name": "Derelict Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "kinder-plots", "name": "Kinder Plots", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "last-landings", "name": "Last Landings", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Scrapyard" },
  { "id": "remote-outpost-terminus", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1521", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1523", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1524", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1525", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1526", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1535", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1536", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1538", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1539", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1540", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1543", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1550", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1553", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1555", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1556", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial outpost" },
  { "id": "remote-outpost-terminus-1562", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1564", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1571", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "remote-outpost-terminus-1578", "name": "Remote Outpost", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Colonial bunker" },
  { "id": "rough-landing", "name": "Rough Landing", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "scarper-s-turn", "name": "Scarper's Turn", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "stonetree", "name": "Stonetree", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "watcher-s-depot", "name": "Watcher's Depot", "kind": "outpost", "parent": "terminus", "system": "pyro", "designation": "Outpost" },
  { "id": "derelict-outpost-vatra", "name": "Derelict Outpost", "kind": "outpost", "parent": "vatra", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "seer-s-canyon", "name": "Seer's Canyon", "kind": "outpost", "parent": "vatra", "system": "pyro", "designation": "Scrapyard" },
  { "id": "derelict-outpost-vuur", "name": "Derelict Outpost", "kind": "outpost", "parent": "vuur", "system": "pyro", "designation": "Derelict outpost" },
  { "id": "barton-flats-aid-shelter", "name": "Barton Flats Aid Shelter", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Outpost" },
  { "id": "boondoggle", "name": "Boondoggle", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Forward operating base" },
  { "id": "frontier-fighters-hideout-001-aberdeen", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-aberdeen", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-aberdeen", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdms-anderson", "name": "HDMS-Anderson", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-norgaard", "name": "HDMS-Norgaard", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Outpost" },
  { "id": "klescher-borehole-a", "name": "Klescher Borehole A", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Underground facility" },
  { "id": "klescher-borehole-b", "name": "Klescher Borehole B", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Prison" },
  { "id": "mining-base-01k-i43", "name": "Mining Base #01K-I43", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-bbr-4jq", "name": "Mining Base #BBR-4JQ", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s1b1", "name": "Onyx Facility S1B1", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b10", "name": "Onyx Facility S1B10", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b2", "name": "Onyx Facility S1B2", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b3", "name": "Onyx Facility S1B3", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b4", "name": "Onyx Facility S1B4", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b5", "name": "Onyx Facility S1B5", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b6", "name": "Onyx Facility S1B6", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b7", "name": "Onyx Facility S1B7", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b8", "name": "Onyx Facility S1B8", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1b9", "name": "Onyx Facility S1B9", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Onyx facility" },
  { "id": "the-grove", "name": "The Grove", "kind": "outpost", "parent": "aberdeen", "system": "stanton", "designation": "Forward operating base" },
  { "id": "mining-base-0yx-o7z", "name": "Mining Base #0YX-O7Z", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-4r0-nvx", "name": "Mining Base #4R0-NVX", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-74h-2do", "name": "Mining Base #74H-2DO", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-7yh-jx7", "name": "Mining Base #7YH-JX7", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-8pv-wne", "name": "Mining Base #8PV-WNE", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-a73-htj", "name": "Mining Base #A73-HTJ", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-bre-582", "name": "Mining Base #BRE-582", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-bsk-ij5", "name": "Mining Base #BSK-IJ5", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-xjz-jr2-arccorp", "name": "Mining Base #XJZ-JR2", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "the-sky-scraper", "name": "The Sky Scraper", "kind": "outpost", "parent": "arccorp", "system": "stanton", "designation": "Racetrack" },
  { "id": "coven", "name": "Coven", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Forward operating base" },
  { "id": "frontier-fighters-hideout-001-arial", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-arial", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-arial", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-arial", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-005-arial", "name": "Frontier Fighters Hideout #005", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdms-bezdek", "name": "HDMS-Bezdek", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-lathan", "name": "HDMS-Lathan", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-6in-p02", "name": "Mining Base #6IN-P02", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s1a1", "name": "Onyx Facility S1A1", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a10", "name": "Onyx Facility S1A10", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a2", "name": "Onyx Facility S1A2", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a3", "name": "Onyx Facility S1A3", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a4", "name": "Onyx Facility S1A4", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a5", "name": "Onyx Facility S1A5", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a6", "name": "Onyx Facility S1A6", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a7", "name": "Onyx Facility S1A7", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a8", "name": "Onyx Facility S1A8", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1a9", "name": "Onyx Facility S1A9", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Onyx facility" },
  { "id": "smokestack", "name": "Smokestack", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Forward operating base" },
  { "id": "the-dregs", "name": "The Dregs", "kind": "outpost", "parent": "arial", "system": "stanton", "designation": "Forward operating base" },
  { "id": "blighter-s-run", "name": "Blighter's Run", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Forward operating base" },
  { "id": "frontier-fighters-hideout-001-calliope", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-calliope", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-calliope", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-calliope", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "hasbin-hall", "name": "Hasbin Hall", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Forward operating base" },
  { "id": "hasbin-hall-maybe-at-lat-10-long-141", "name": "Hasbin Hall (maybe at Lat -10, Long 141)", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Forward operating base" },
  { "id": "mining-base-1xa-3gi", "name": "Mining Base #1XA-3GI", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-al5-xpd", "name": "Mining Base #AL5-XPD", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-cvf-t6h", "name": "Mining Base #CVF-T6H", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-go4-ch0", "name": "Mining Base #GO4-CH0", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mt-securitycenter-6ee-gvh-9", "name": "MT SecurityCenter 6EE-GVH-9", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-ctb-b3u-1", "name": "MT SecurityCenter CTB-B3U-1", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-dxc-25g-l", "name": "MT SecurityCenter DXC-25G-L", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-fq5-urx-8", "name": "MT SecurityCenter FQ5-URX-8", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-h36-ybg-r", "name": "MT SecurityCenter H36-YBG-R", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-jwb-d9l-4", "name": "MT SecurityCenter JWB-D9L-4", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-kws-gpz-5", "name": "MT SecurityCenter KWS-GPZ-5", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-plm-9yw-q", "name": "MT SecurityCenter PLM-9YW-Q", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-vd9-87r-p", "name": "MT SecurityCenter VD9-87R-P", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Security outpost" },
  { "id": "onyx-facility-s4a1", "name": "Onyx Facility S4A1", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a10", "name": "Onyx Facility S4A10", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a2", "name": "Onyx Facility S4A2", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a3", "name": "Onyx Facility S4A3", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a4", "name": "Onyx Facility S4A4", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a5", "name": "Onyx Facility S4A5", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a6", "name": "Onyx Facility S4A6", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a7", "name": "Onyx Facility S4A7", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a8", "name": "Onyx Facility S4A8", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4a9", "name": "Onyx Facility S4A9", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Onyx facility" },
  { "id": "rayari-anvik-research-outpost", "name": "Rayari Anvik Research Outpost", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Outpost" },
  { "id": "rayari-kaltag-research-outpost", "name": "Rayari Kaltag Research Outpost", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Outpost" },
  { "id": "regiment-downs", "name": "Regiment Downs", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Forward operating base" },
  { "id": "shubin-mining-facility-smca-6", "name": "Shubin Mining Facility SMCa-6", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-mining-facility-smca-8", "name": "Shubin Mining Facility SMCa-8", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-processing-facility-spmc-10", "name": "Shubin Processing Facility SPMC-10", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spmc-11", "name": "Shubin Processing Facility SPMC-11", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spmc-14", "name": "Shubin Processing Facility SPMC-14", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spmc-3", "name": "Shubin Processing Facility SPMC-3", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spmc-5", "name": "Shubin Processing Facility SPMC-5", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "spmc-1", "name": "SPMC-1", "kind": "outpost", "parent": "calliope", "system": "stanton", "designation": "Underground facility" },
  { "id": "abandoned-outpost-cellin", "name": "Abandoned Outpost", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "ashburn-channel-aid-shelter", "name": "Ashburn Channel Aid Shelter", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "consumption", "name": "Consumption", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Forward operating base" },
  { "id": "fetch", "name": "Fetch", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Forward operating base" },
  { "id": "flanagan-s-ravine-aid-shelter", "name": "Flanagan's Ravine Aid Shelter", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "frontier-fighters-hideout-001-cellin", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-cellin", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-cellin", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-cellin", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "gallete-family-farms", "name": "Gallete Family Farms", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "hickes-research-outpost", "name": "Hickes Research Outpost", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "julep-ravine-aid-shelter", "name": "Julep Ravine Aid Shelter", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-4pi-3yy", "name": "Mining Base #4PI-3YY", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-qxs-nbs", "name": "Mining Base #QXS-NBS", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-urb-h3v", "name": "Mining Base #URB-H3V", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mogote-aid-shelter", "name": "Mogote Aid Shelter", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "nt-999-xv", "name": "NT-999-XV", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "onyx-facility-s2a1", "name": "Onyx Facility S2A1", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a10", "name": "Onyx Facility S2A10", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a2", "name": "Onyx Facility S2A2", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a3", "name": "Onyx Facility S2A3", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a4", "name": "Onyx Facility S2A4", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a5", "name": "Onyx Facility S2A5", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a6", "name": "Onyx Facility S2A6", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a7", "name": "Onyx Facility S2A7", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a8", "name": "Onyx Facility S2A8", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2a9", "name": "Onyx Facility S2A9", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Onyx facility" },
  { "id": "private-property", "name": "Private Property", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Drug lab" },
  { "id": "security-post-awala", "name": "Security Post Awala", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-birbari", "name": "Security Post Birbari", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-chilad", "name": "Security Post Chilad", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-criska", "name": "Security Post Criska", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-dipur", "name": "Security Post Dipur", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-gandan", "name": "Security Post Gandan", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-kota", "name": "Security Post Kota", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-lespin", "name": "Security Post Lespin", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-pakote", "name": "Security Post Pakote", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-saktigar", "name": "Security Post Saktigar", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-sharga", "name": "Security Post Sharga", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Security outpost" },
  { "id": "stone-s-throw", "name": "Stone's Throw", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Forward operating base" },
  { "id": "terra-mills-hydrofarm", "name": "Terra Mills HydroFarm", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "the-hollows", "name": "The Hollows", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Forward operating base" },
  { "id": "tram-and-myers-mining", "name": "Tram & Myers Mining", "kind": "outpost", "parent": "cellin", "system": "stanton", "designation": "Outpost" },
  { "id": "derelict-outpost-1-clio", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "frontier-fighters-hideout-001-clio", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-clio", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-clio", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-clio", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-005-clio", "name": "Frontier Fighters Hideout #005", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Underground facility" },
  { "id": "kant-s-peak", "name": "Kant's Peak", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Forward operating base" },
  { "id": "mining-base-jug-0kz", "name": "Mining Base #JUG-0KZ", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-u5x-ngq", "name": "Mining Base #U5X-NGQ", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-udk-ijx", "name": "Mining Base #UDK-IJX", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s4b1", "name": "Onyx Facility S4B1", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b10", "name": "Onyx Facility S4B10", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b2", "name": "Onyx Facility S4B2", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b3", "name": "Onyx Facility S4B3", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b4", "name": "Onyx Facility S4B4", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b5", "name": "Onyx Facility S4B5", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b6", "name": "Onyx Facility S4B6", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b7", "name": "Onyx Facility S4B7", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b8", "name": "Onyx Facility S4B8", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4b9", "name": "Onyx Facility S4B9", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Onyx facility" },
  { "id": "rayari-cantwell-research-outpost", "name": "Rayari Cantwell Research Outpost", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Outpost" },
  { "id": "rayari-mcgrath-research-outpost", "name": "Rayari McGrath Research Outpost", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Outpost" },
  { "id": "tremonte", "name": "Tremonte", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Forward operating base" },
  { "id": "xgr-snake-pit", "name": "XGR - Snake Pit", "kind": "outpost", "parent": "clio", "system": "stanton", "designation": "Racetrack" },
  { "id": "august-dunlow-spaceport", "name": "August Dunlow Spaceport", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Spaceport" },
  { "id": "caplan-circuit", "name": "Caplan Circuit", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Racetrack" },
  { "id": "cloudrest-retreat", "name": "Cloudrest Retreat", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "empyrean-park", "name": "Empyrean Park", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "mining-base-51f-ogh", "name": "Mining Base #51F-OGH", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-io3-h1f", "name": "Mining Base #IO3-H1F", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-r75-5pz", "name": "Mining Base #R75-5PZ", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "orison-admin-center-platform", "name": "Orison - Admin Center Platform", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "orison-brushwood-platform", "name": "Orison - Brushwood Platform", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "orison-hartmoore-platform", "name": "Orison - Hartmoore Platform", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "orison-solanki-platform", "name": "Orison - Solanki Platform", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "prospect-point", "name": "Prospect Point", "kind": "outpost", "parent": "crusader", "system": "stanton", "designation": "Floating platform" },
  { "id": "arccorp-mining-area-141", "name": "ArcCorp Mining Area 141", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "bountiful-harvest-hydroponics", "name": "Bountiful Harvest Hydroponics", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "brio-s-breaker-yard", "name": "Brio's Breaker Yard", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Scrapyard" },
  { "id": "cp-betty-dr2026", "name": "CP Betty DR2026", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Racetrack" },
  { "id": "derelict-outpost-001", "name": "Derelict Outpost #001", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-002-daymar", "name": "Derelict Outpost #002", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-003", "name": "Derelict Outpost #003", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-004", "name": "Derelict Outpost #004", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-005-daymar", "name": "Derelict Outpost #005", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-006-daymar", "name": "Derelict Outpost #006", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "dunlow-ridge-aid-shelter", "name": "Dunlow Ridge Aid Shelter", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "eager-flats-aid-shelter", "name": "Eager Flats Aid Shelter", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "frontier-fighters-hideout-001-daymar", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-daymar", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-daymar", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-daymar", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "hospice", "name": "Hospice", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Forward operating base" },
  { "id": "jumptown", "name": "JumpTown", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Drug lab" },
  { "id": "kudre-ore", "name": "Kudre Ore", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-e38-s5g", "name": "Mining Base #E38-S5G", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-w79-2h7", "name": "Mining Base #W79-2H7", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "minlo-spire", "name": "Minlo Spire", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Forward operating base" },
  { "id": "nt-999-xvi", "name": "NT-999-XVI", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "nuen-waste-management", "name": "Nuen Waste Management", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Drug lab" },
  { "id": "onyx-facility-s2b1", "name": "Onyx Facility S2B1", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b10", "name": "Onyx Facility S2B10", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b2", "name": "Onyx Facility S2B2", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b3", "name": "Onyx Facility S2B3", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b4", "name": "Onyx Facility S2B4", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b5", "name": "Onyx Facility S2B5", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b6", "name": "Onyx Facility S2B6", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b7", "name": "Onyx Facility S2B7", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b8", "name": "Onyx Facility S2B8", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2b9", "name": "Onyx Facility S2B9", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Onyx facility" },
  { "id": "security-post-dawu", "name": "Security Post Dawu", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-erden", "name": "Security Post Erden", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-menian", "name": "Security Post Menian", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-moluto", "name": "Security Post Moluto", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-prashad", "name": "Security Post Prashad", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-reawick", "name": "Security Post Reawick", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-tavan", "name": "Security Post Tavan", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-thaquray", "name": "Security Post Thaquray", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-ulaga", "name": "Security Post Ulaga", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-yafa", "name": "Security Post Yafa", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Security outpost" },
  { "id": "shubin-mining-facility-scd-1", "name": "Shubin Mining Facility SCD-1", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "tamdon-plains-aid-shelter", "name": "Tamdon Plains Aid Shelter", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "the-garden", "name": "The Garden", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "tpf", "name": "TPF", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Underground facility" },
  { "id": "wailing-rock", "name": "Wailing Rock", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Forward operating base" },
  { "id": "wolf-point-aid-shelter", "name": "Wolf Point Aid Shelter", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Outpost" },
  { "id": "yadar-valley", "name": "Yadar Valley", "kind": "outpost", "parent": "daymar", "system": "stanton", "designation": "Racetrack" },
  { "id": "adair-s-retreal", "name": "Adair's Retreal", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Forward operating base" },
  { "id": "bud-s-growery", "name": "Bud's Growery", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Outpost" },
  { "id": "derelict-outpost-1-euterpe", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "devlin-scrap-and-salvage", "name": "Devlin Scrap & Salvage", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Scrapyard" },
  { "id": "frontier-fighters-hideout-001-euterpe", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-euterpe", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-euterpe", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-euterpe", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Underground facility" },
  { "id": "mining-base-x92-iva", "name": "Mining Base #X92-IVA", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-xjz-jr2-euterpe", "name": "Mining Base #XJZ-JR2", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s4c1", "name": "Onyx Facility S4C1", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c10", "name": "Onyx Facility S4C10", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c2", "name": "Onyx Facility S4C2", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c3", "name": "Onyx Facility S4C3", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c4", "name": "Onyx Facility S4C4", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c5", "name": "Onyx Facility S4C5", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c6", "name": "Onyx Facility S4C6", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c7", "name": "Onyx Facility S4C7", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c8", "name": "Onyx Facility S4C8", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s4c9", "name": "Onyx Facility S4C9", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Onyx facility" },
  { "id": "shanks", "name": "Shanks", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Forward operating base" },
  { "id": "the-icebreaker", "name": "The Icebreaker", "kind": "outpost", "parent": "euterpe", "system": "stanton", "designation": "Racetrack" },
  { "id": "broken-patch", "name": "Broken Patch", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Forward operating base" },
  { "id": "covalex-distribution-centre-s1dc06", "name": "Covalex Distribution Centre S1DC06", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "cutter-s-rig-ocean-forge", "name": "Cutter's Rig (Ocean Forge)", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "derelict-outpost-1-hurston", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-10-hurston", "name": "Derelict Outpost 10", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-2-hurston", "name": "Derelict Outpost 2", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-3", "name": "Derelict Outpost 3", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-4", "name": "Derelict Outpost 4", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-5", "name": "Derelict Outpost 5", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-6-hurston", "name": "Derelict Outpost 6", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-7-hurston", "name": "Derelict Outpost 7", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-8-hurston", "name": "Derelict Outpost 8", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-9-hurston", "name": "Derelict Outpost 9", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "dupree-industrial-manufacturing-facility", "name": "Dupree Industrial Manufacturing Facility", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "echo-isle", "name": "Echo Isle", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Drug lab" },
  { "id": "finn-s-foley-hidden-tent-under-a-rock", "name": "Finn's Foley Hidden Tent under a rock", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "finn-s-folly-hydrona-farm", "name": "Finn's Folly (Hydrona Farm)", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "greycat-stanton-i-production-complex-b", "name": "Greycat Stanton I Production Complex-B", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "hdms-edmond", "name": "HDMS-Edmond", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-hadley", "name": "HDMS-Hadley", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-oparei", "name": "HDMS-Oparei", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-pinewood", "name": "HDMS-Pinewood", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-stanhope", "name": "HDMS-Stanhope", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-thedus", "name": "HDMS-Thedus", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Outpost" },
  { "id": "hdof-palomar", "name": "HDOF-Palomar", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdpc-cassillo", "name": "HDPC-Cassillo", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "hdpc-farnesway", "name": "HDPC-Farnesway", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "hdrso-baier", "name": "HDRSO-Baier", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-bardie", "name": "HDRSO-Bardie", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-bersch", "name": "HDRSO-Bersch", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-bowes", "name": "HDRSO-Bowes", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-brel", "name": "HDRSO-Brel", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-cronshaw", "name": "HDRSO-Cronshaw", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-foster", "name": "HDRSO-Foster", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-franz", "name": "HDRSO-Franz", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-giblin", "name": "HDRSO-Giblin", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-hosley", "name": "HDRSO-Hosley", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-malloy", "name": "HDRSO-Malloy", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-marling", "name": "HDRSO-Marling", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-mckuen", "name": "HDRSO-McKuen", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-newman", "name": "HDRSO-Newman", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-olliff", "name": "HDRSO-Olliff", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-pearce", "name": "HDRSO-Pearce", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-sheppard", "name": "HDRSO-Sheppard", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-simms", "name": "HDRSO-Simms", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-stott", "name": "HDRSO-Stott", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-tillman", "name": "HDRSO-Tillman", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-walker", "name": "HDRSO-Walker", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdrso-wyatt", "name": "HDRSO-Wyatt", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Security outpost" },
  { "id": "hdsf-adlai", "name": "HDSF-Adlai", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-barnabas", "name": "HDSF-Barnabas", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-breckinridge", "name": "HDSF-Breckinridge", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-colfax", "name": "HDSF-Colfax", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-damaris", "name": "HDSF-Damaris", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-elbridge", "name": "HDSF-Elbridge", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-hendricks", "name": "HDSF-Hendricks", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-hiram", "name": "HDSF-Hiram", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-hobart", "name": "HDSF-Hobart", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-ishmael", "name": "HDSF-Ishmael", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-millerand", "name": "HDSF-Millerand", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-rufus", "name": "HDSF-Rufus", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-sherman", "name": "HDSF-Sherman", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-tamar", "name": "HDSF-Tamar", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-tompkins", "name": "HDSF-Tompkins", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdsf-zacharias", "name": "HDSF-Zacharias", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Underground facility" },
  { "id": "lorville-outskirts", "name": "Lorville Outskirts", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Racetrack" },
  { "id": "lowdown", "name": "Lowdown", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Forward operating base" },
  { "id": "ludlow-garagetown", "name": "Ludlow (GarageTown)", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "maker-s-point", "name": "Maker's Point", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "mining-base-365-ynz", "name": "Mining Base #365-YNZ", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-7li-0oa", "name": "Mining Base #7LI-0OA", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-lbp-un5", "name": "Mining Base #LBP-UN5", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-wuo-zru", "name": "Mining Base #WUO-ZRU", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "picker-s-field", "name": "Picker's Field", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "rappel", "name": "Rappel", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "reclamation-and-disposal-orinth", "name": "Reclamation & Disposal Orinth", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Scrapyard" },
  { "id": "rico-s-remains", "name": "Rico's Remains", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Forward operating base" },
  { "id": "sakura-sun-magnolia-workcenter", "name": "Sakura Sun Magnolia Workcenter", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Distribution centre" },
  { "id": "trilo", "name": "Trilo", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Forward operating base" },
  { "id": "weeping-cove", "name": "Weeping Cove", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "zephyr-windmill", "name": "Zephyr (Windmill)", "kind": "outpost", "parent": "hurston", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "derelict-outpost-1-ita", "name": "Derelict Outpost #1", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-2-ita", "name": "Derelict Outpost #2", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "frontier-fighters-hideout-001-ita", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-ita", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Underground facility" },
  { "id": "hdms-ryder", "name": "HDMS-Ryder", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-woodruff", "name": "HDMS-Woodruff", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-igb-fxw", "name": "Mining Base #IGB-FXW", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-yto-glq", "name": "Mining Base #YTO-GLQ", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s1d1", "name": "Onyx Facility S1D1", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d10", "name": "Onyx Facility S1D10", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d2", "name": "Onyx Facility S1D2", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d3", "name": "Onyx Facility S1D3", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d4", "name": "Onyx Facility S1D4", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d5", "name": "Onyx Facility S1D5", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d6", "name": "Onyx Facility S1D6", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d7", "name": "Onyx Facility S1D7", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d8", "name": "Onyx Facility S1D8", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1d9", "name": "Onyx Facility S1D9", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Onyx facility" },
  { "id": "the-shades", "name": "The Shades", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Forward operating base" },
  { "id": "thimblerig", "name": "Thimblerig", "kind": "outpost", "parent": "ita", "system": "stanton", "designation": "Forward operating base" },
  { "id": "arccorp-security-post-011", "name": "ArcCorp Security Post 011", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-017", "name": "ArcCorp Security Post 017", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-024", "name": "ArcCorp Security Post 024", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-029", "name": "ArcCorp Security Post 029", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-033", "name": "ArcCorp Security Post 033", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-038", "name": "ArcCorp Security Post 038", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-042", "name": "ArcCorp Security Post 042", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-045", "name": "ArcCorp Security Post 045", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-052", "name": "ArcCorp Security Post 052", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-059", "name": "ArcCorp Security Post 059", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-060", "name": "ArcCorp Security Post 060", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "balto-s-blind", "name": "Balto's Blind", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "buckets", "name": "Buckets", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "burnout", "name": "Burnout", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "derelict-outpost-1-lyria", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "downlow", "name": "Downlow", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "elsewhere", "name": "Elsewhere", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-001-lyria", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-lyria", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-lyria", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-lyria", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-005-lyria", "name": "Frontier Fighters Hideout #005", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-006-lyria", "name": "Frontier Fighters Hideout #006", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-007", "name": "Frontier Fighters Hideout #007", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "humboldt-mines", "name": "Humboldt Mines", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Outpost" },
  { "id": "last-day", "name": "Last Day", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "launch-pad", "name": "Launch Pad", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "loveridge-mineral-reserve", "name": "Loveridge Mineral Reserve", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-7iq-29q", "name": "Mining Base #7IQ-29Q", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-czw-rry", "name": "Mining Base #CZW-RRY", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-n6j-xkh", "name": "Mining Base #N6J-XKH", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s3a1", "name": "Onyx Facility S3A1", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a10", "name": "Onyx Facility S3A10", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a2", "name": "Onyx Facility S3A2", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a3", "name": "Onyx Facility S3A3", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a4", "name": "Onyx Facility S3A4", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a5", "name": "Onyx Facility S3A5", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a6", "name": "Onyx Facility S3A6", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a7", "name": "Onyx Facility S3A7", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a8", "name": "Onyx Facility S3A8", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3a9", "name": "Onyx Facility S3A9", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Onyx facility" },
  { "id": "operations-depot-lyria", "name": "Operations Depot Lyria", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Security outpost" },
  { "id": "rock-bottom", "name": "Rock Bottom", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "shubin-mining-facility-sal-2", "name": "Shubin Mining Facility SAL-2", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-mining-facility-sal-5", "name": "Shubin Mining Facility SAL-5", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-processing-facility-spal-12", "name": "Shubin Processing Facility SPAL-12", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spal-16", "name": "Shubin Processing Facility SPAL-16", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spal-21", "name": "Shubin Processing Facility SPAL-21", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spal-3", "name": "Shubin Processing Facility SPAL-3", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spal-7", "name": "Shubin Processing Facility SPAL-7", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "shubin-processing-facility-spal-9", "name": "Shubin Processing Facility SPAL-9", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "teddy-s-playhouse", "name": "Teddy's Playhouse", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "the-orphanage", "name": "The Orphanage", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Drug lab" },
  { "id": "the-pit", "name": "The Pit", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "wheeler-s", "name": "Wheeler's", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Underground facility" },
  { "id": "world-s-end", "name": "World's End", "kind": "outpost", "parent": "lyria", "system": "stanton", "designation": "Forward operating base" },
  { "id": "frontier-fighters-hideout-001-magda", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-magda", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Underground facility" },
  { "id": "gonzo", "name": "Gonzo", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Forward operating base" },
  { "id": "hdms-hahn", "name": "HDMS-Hahn", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Outpost" },
  { "id": "hdms-perlman", "name": "HDMS-Perlman", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Outpost" },
  { "id": "mining-base-odd-e9b", "name": "Mining Base #ODD-E9B", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-r08-y3k", "name": "Mining Base #R08-Y3K", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "nevermind", "name": "Nevermind", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Forward operating base" },
  { "id": "onyx-facility-s1c1", "name": "Onyx Facility S1C1", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c10", "name": "Onyx Facility S1C10", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c2", "name": "Onyx Facility S1C2", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c3", "name": "Onyx Facility S1C3", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c4", "name": "Onyx Facility S1C4", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c5", "name": "Onyx Facility S1C5", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c6", "name": "Onyx Facility S1C6", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c7", "name": "Onyx Facility S1C7", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c8", "name": "Onyx Facility S1C8", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s1c9", "name": "Onyx Facility S1C9", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Onyx facility" },
  { "id": "rastar-location-0", "name": "Rastar-location-0", "kind": "outpost", "parent": "magda", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "astor-s-clearing", "name": "Astor's Clearing", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "bloodshot-ridge", "name": "BloodShot Ridge", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "calhoun-pass-emergency-shelter", "name": "Calhoun Pass Emergency Shelter", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "clear-view-emergency-shelter", "name": "Clear View Emergency Shelter", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "covalex-distribution-centre-s4dc05", "name": "Covalex Distribution Centre S4DC05", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "cry-astro-processing-plant-19-02", "name": "Cry-Astro Processing Plant 19-02", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "cry-astro-processing-plant-34-12", "name": "Cry-Astro Processing Plant 34-12", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "derelict-outpost-1-microtech", "name": "Derelict Outpost #1", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-10-microtech", "name": "Derelict Outpost #10", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-2-microtech", "name": "Derelict Outpost #2", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-3-east-babbage", "name": "Derelict Outpost #3 (East Babbage)", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-4-west-babbage", "name": "Derelict Outpost #4 (West Babbage)", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-5-at-the-river", "name": "Derelict Outpost #5 (at the river)", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-6-microtech", "name": "Derelict Outpost #6", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-7-microtech", "name": "Derelict Outpost #7", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-8-microtech", "name": "Derelict Outpost #8", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-9-microtech", "name": "Derelict Outpost #9", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "drifters", "name": "Drifters", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Forward operating base" },
  { "id": "dunboro", "name": "Dunboro", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "frostbite", "name": "FrostBite", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "greycat-stanton-iv-production-complex-a", "name": "Greycat Stanton IV Production Complex-A", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "harper-s-point", "name": "Harper's Point", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "hela-s-regret", "name": "Hela's Regret", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Forward operating base" },
  { "id": "kelo-bottom", "name": "Kelo Bottom", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Forward operating base" },
  { "id": "microtech-logistics-depot-s4ld01", "name": "Microtech Logistics Depot S4LD01", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "microtech-logistics-depot-s4ld13", "name": "Microtech Logistics Depot S4LD13", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "mining-base-5u5-tlc", "name": "Mining Base #5U5-TLC", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-q9q-090", "name": "Mining Base #Q9Q-090", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-r7j-wj7", "name": "Mining Base #R7J-WJ7", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-rcd-ob3", "name": "Mining Base #RCD-OB3", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-sag-2un", "name": "Mining Base #SAG-2UN", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "moreland-hills", "name": "Moreland Hills", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "mt-datacenter-2ub-rb9-5", "name": "MT DataCenter 2UB-RB9-5", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-4hj-lve-a", "name": "MT DataCenter 4HJ-LVE-A", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-5wq-r2v-c", "name": "MT DataCenter 5WQ-R2V-C", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-8fk-q2x-k", "name": "MT DataCenter 8FK-Q2X-K", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-d79-ecg-r", "name": "MT DataCenter D79-ECG-R", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-e2q-nsg-y", "name": "MT DataCenter E2Q-NSG-Y", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-kh3-aae-l", "name": "MT DataCenter KH3-AAE-L", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-l8p-juc-8-offline", "name": "MT DataCenter L8P-JUC-8 (Offline)", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-qvx-j88-j", "name": "MT DataCenter QVX-J88-J", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-datacenter-tmg-xev-2", "name": "MT DataCenter TMG-XEV-2", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-opcenter-tli-4", "name": "MT OpCenter TLI-4", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Underground facility" },
  { "id": "mt-securitycenter-4hj-lve-a", "name": "MT SecurityCenter 4HJ-LVE-A", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-9pl-q42-k", "name": "MT SecurityCenter 9PL-Q42-K", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-9wb-hv7-p", "name": "MT SecurityCenter 9WB-HV7-P", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-bh5-keh-6", "name": "MT SecurityCenter BH5-KEH-6", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-d66-crw-f", "name": "MT SecurityCenter D66-CRW-F", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-drc-f2s-6", "name": "MT SecurityCenter DRC-F2S-6", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-e6c-brt-m", "name": "MT SecurityCenter E6C-BRT-M", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-gws-nm3-e", "name": "MT SecurityCenter GWS-NM3-E", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-oee-5rg-5", "name": "MT SecurityCenter OEE-5RG-5", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-slp-vc3-w", "name": "MT SecurityCenter SLP-VC3-W", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-udb-24w-2", "name": "MT SecurityCenter UDB-24W-2", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "mt-securitycenter-xgt-33w-7", "name": "MT SecurityCenter XGT-33W-7", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Security outpost" },
  { "id": "nuiqsut-emergency-shelter", "name": "Nuiqsut Emergency Shelter", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "outpost-54", "name": "Outpost 54", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Drug lab" },
  { "id": "point-wain-emergency-shelter", "name": "Point Wain Emergency Shelter", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "raven-s-roost", "name": "Raven's Roost", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Drug lab" },
  { "id": "rayari-deltana-research-outpost", "name": "Rayari Deltana Research Outpost", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "razor-s-edge", "name": "Razor's Edge", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Derelict settlement" },
  { "id": "river-rapids-run-finish", "name": "River Rapids Run Finish", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Racetrack" },
  { "id": "sakura-sun-goldenrod-workcenter", "name": "Sakura Sun Goldenrod Workcenter", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Distribution centre" },
  { "id": "shubin-mining-facility-sm0-10", "name": "Shubin Mining Facility SM0-10", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-mining-facility-sm0-13", "name": "Shubin Mining Facility SM0-13", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-mining-facility-sm0-18", "name": "Shubin Mining Facility SM0-18", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "shubin-mining-facility-sm0-22", "name": "Shubin Mining Facility SM0-22", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Outpost" },
  { "id": "the-barrens", "name": "The Barrens", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Forward operating base" },
  { "id": "the-necropolis", "name": "The Necropolis", "kind": "outpost", "parent": "microtech", "system": "stanton", "designation": "Drug lab" },
  { "id": "ako-s-return", "name": "Ako's Return", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Forward operating base" },
  { "id": "arccorp-mining-area-045", "name": "ArcCorp Mining Area 045", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Outpost" },
  { "id": "arccorp-mining-area-048", "name": "ArcCorp Mining Area 048", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Outpost" },
  { "id": "arccorp-mining-area-056", "name": "ArcCorp Mining Area 056", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Outpost" },
  { "id": "arccorp-mining-area-061", "name": "ArcCorp Mining Area 061", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Outpost" },
  { "id": "arccorp-processing-center-115", "name": "ArcCorp Processing Center 115", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "arccorp-processing-center-123", "name": "ArcCorp Processing Center 123", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "arccorp-security-post-066", "name": "ArcCorp Security Post 066", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-074", "name": "ArcCorp Security Post 074", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-078", "name": "ArcCorp Security Post 078", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-087", "name": "ArcCorp Security Post 087", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-089", "name": "ArcCorp Security Post 089", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-092", "name": "ArcCorp Security Post 092", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-094-wala", "name": "ArcCorp Security Post 094", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-094-wala-474", "name": "ArcCorp Security Post 094", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-108", "name": "ArcCorp Security Post 108", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "arccorp-security-post-111", "name": "ArcCorp Security Post 111", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Security outpost" },
  { "id": "derelict-outpost-1-wala", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "frontier-fighters-hideout-001-wala", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-wala", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-wala", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-wala", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-005-wala", "name": "Frontier Fighters Hideout #005", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-006-wala", "name": "Frontier Fighters Hideout #006", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "good-times-temple", "name": "Good Times Temple", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "lost-and-found", "name": "Lost and Found", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Underground facility" },
  { "id": "mining-base-8cg-osa", "name": "Mining Base #8CG-OSA", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-oyv-jke", "name": "Mining Base #OYV-JKE", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-rsv-8hl", "name": "Mining Base #RSV-8HL", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "onyx-facility-s3b1", "name": "Onyx Facility S3B1", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b10", "name": "Onyx Facility S3B10", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b2", "name": "Onyx Facility S3B2", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b3", "name": "Onyx Facility S3B3", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b4", "name": "Onyx Facility S3B4", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b5", "name": "Onyx Facility S3B5", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b6", "name": "Onyx Facility S3B6", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b7", "name": "Onyx Facility S3B7", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b8", "name": "Onyx Facility S3B8", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s3b9", "name": "Onyx Facility S3B9", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Onyx facility" },
  { "id": "paradise-cove-old-location", "name": "Paradise Cove (old Location)", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Drug lab" },
  { "id": "samson-and-son-s-salvage-yard-old", "name": "Samson & Son's Salvage Yard (old)", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Scrapyard" },
  { "id": "scuttle", "name": "Scuttle", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Forward operating base" },
  { "id": "shady-glen-farms", "name": "Shady Glen Farms", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Outpost" },
  { "id": "washout", "name": "Washout", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Forward operating base" },
  { "id": "wiley-flats", "name": "Wiley Flats", "kind": "outpost", "parent": "wala", "system": "stanton", "designation": "Forward operating base" },
  { "id": "afterlife", "name": "Afterlife", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "arccorp-mining-area-157", "name": "ArcCorp Mining Area 157", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "aston-ridge-aid-shelter", "name": "Aston Ridge Aid Shelter", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "benson-mining-outpost", "name": "Benson Mining Outpost", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "connor-s", "name": "Connor's", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "deakins-research-outpost", "name": "Deakins Research Outpost", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "derelict-outpost-002-yela", "name": "Derelict Outpost #002", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "derelict-outpost-1-yela", "name": "Derelict Outpost 1", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Derelict outpost" },
  { "id": "frontier-fighters-hideout-001-yela", "name": "Frontier Fighters Hideout #001", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-002-yela", "name": "Frontier Fighters Hideout #002", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-003-yela", "name": "Frontier Fighters Hideout #003", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-004-yela", "name": "Frontier Fighters Hideout #004", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "frontier-fighters-hideout-005-yela", "name": "Frontier Fighters Hideout #005", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "half-stack", "name": "Half Stack", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Forward operating base" },
  { "id": "kosso-basin-aid-shelter", "name": "Kosso Basin Aid Shelter", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "mainline", "name": "Mainline", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Forward operating base" },
  { "id": "miner-s-lament", "name": "Miner's Lament", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Racetrack", "orbital": true },
  { "id": "mining-base-q4u-i20", "name": "Mining Base #Q4U-I20", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-uu6-1ei", "name": "Mining Base #UU6-1EI", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "mining-base-z48-013", "name": "Mining Base #Z48-013", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Asteroid base", "orbital": true },
  { "id": "nakamura-valley-aid-shelter", "name": "Nakamura Valley Aid Shelter", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "nt-999-xx", "name": "NT-999-XX", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Drug lab" },
  { "id": "nt-999-xxii", "name": "NT-999-XXII", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "onyx-facility-s2c1", "name": "Onyx Facility S2C1", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c10", "name": "Onyx Facility S2C10", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c2", "name": "Onyx Facility S2C2", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c3", "name": "Onyx Facility S2C3", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c4", "name": "Onyx Facility S2C4", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c5", "name": "Onyx Facility S2C5", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c6", "name": "Onyx Facility S2C6", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c7", "name": "Onyx Facility S2C7", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c8", "name": "Onyx Facility S2C8", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "onyx-facility-s2c9", "name": "Onyx Facility S2C9", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Onyx facility" },
  { "id": "rolo-s-crater", "name": "Rolo's Crater", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Forward operating base" },
  { "id": "security-pos-thasik", "name": "Security Pos tHasik", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-iteke", "name": "Security Post Iteke", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-klipra", "name": "Security Post Klipra", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-moka", "name": "Security Post Moka", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-opal", "name": "Security Post Opal", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "security-post-peska", "name": "Security Post Peska", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-triolet", "name": "Security Post Triolet", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-walvis", "name": "Security Post Walvis", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Security outpost" },
  { "id": "security-post-wan", "name": "Security Post Wan", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" },
  { "id": "talarine-divide-aid-shelter", "name": "Talarine Divide Aid Shelter", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Outpost" },
  { "id": "utopia", "name": "Utopia", "kind": "outpost", "parent": "yela", "system": "stanton", "designation": "Underground facility" }
];

// shared/places/zone-aliases.ts
var ZONE_ALIASES = {
  "afterlife": ["ugf_afterlife"],
  "ako-s-return": ["s3b_fob_abnd_001"],
  "arccorp-mining-area-045": ["arccorp_mining_area_045"],
  "arccorp-mining-area-048": ["arccorp_mining_area_048"],
  "arccorp-mining-area-056": ["arccorp_mining_area_056"],
  "arccorp-mining-area-061": ["arccorp_mining_area_061"],
  "arccorp-processing-center-115": ["arccorp_processing_center_115"],
  "arccorp-processing-center-123": ["arccorp_processing_center_123"],
  "arid-reach": ["rl_col_s_trdpst_otlw_001"],
  "ashburn-channel-aid-shelter": ["ashburn_channel_aid_shelter"],
  "ashland": ["rl_pyro5a_col_m_trdpst_otlw_001"],
  "aston-ridge-aid-shelter": ["aston_ridge_aid_shelter"],
  "august-dunlow-spaceport": ["august_dunlow_spaceport"],
  "baijini-point": ["baijini_point"],
  "balto-s-blind": ["s3a_fob_abnd_006"],
  "benson-mining-outpost": ["benson_mining_outpost"],
  "blackrock-exchange": ["rl_pyro6_col_s_trdpst_indy_001"],
  "blighter-s-run": ["s4a_fob_abnd_001"],
  "bloodshot-ridge": ["drlct_stmnt_006_bloodshotridge_rastarle"],
  "boondoggle": ["s1b_fob_abnd_001"],
  "bountiful-harvest-hydroponics": ["bountiful_harvest_hydroponics"],
  "brio-s-breaker-yard": ["brio_s_breaker_yard"],
  "broken-patch": ["s1_fob_abnd_004"],
  "buckets": ["ugf_buckets"],
  "bud-s-growery": ["bud_s_growery"],
  "bueno-ravine": ["rl_pyro3_col_m_mng_indy_001"],
  "bullock-s-reach": ["rl_pyro6_outpost_col_s_frm_indy_001"],
  "burnout": ["s3a_fob_abnd_005"],
  "calhoun-pass-emergency-shelter": ["calhoun_pass_emergency_shelter"],
  "canard-view": ["rl_pyro6_col_m_trdpst_indy_001"],
  "caplan-circuit": ["tt_rctrk_sfce_st2_caplan"],
  "carver-s-ridge": ["rl_pyro3_col_s_mng_otlw_001"],
  "chawla-s-beach": ["rl_pyro4_col_m_scrp_indy_001"],
  "clear-view-emergency-shelter": ["clear_view_emergency_shelter"],
  "cloudrest-retreat": ["orison_cluster_hotel_002"],
  "connor-s": ["ugf_connors"],
  "consumption": ["s2a_fob_abnd_004"],
  "covalex-distribution-centre-s4dc05": ["s4_dc_cvlx_s4dc05"],
  "covalex-gundo": ["covalex_shipping_hub_gundo"],
  "coven": ["s1a_fob_abnd_003"],
  "cru-l2": ["cru-l2_20858376_2931474"],
  "cru-l3": ["cru-l3_18962165_2664965"],
  "cry-astro-processing-plant-19-02": ["cry-astro_processing_plant_19-02"],
  "cry-astro-processing-plant-34-12": ["cry-astro_processing_plant_34-12"],
  "cutter-s-rig-ocean-forge": ["drlct_stlmnt_007_ocean_forge_rastarle"],
  "devlin-scrap-and-salvage": ["devlin_scrap___salvage"],
  "downlow": ["s3a_fob_abnd_003"],
  "drifters": ["s4_fob_abnd_002"],
  "dunlow-ridge-aid-shelter": ["dunlow_ridge_aid_shelter"],
  "dupree-industrial-manufacturing-facility": ["s1_dc_dpre_imf"],
  "eager-flats-aid-shelter": ["eager_flats_aid_shelter"],
  "echo-isle": ["jumptown_echoisle"],
  "elsewhere": ["ugf_elsewhere"],
  "empyrean-park": ["orison_cluster_hotel_001"],
  "everus-harbor": ["everus_harbor"],
  "fallow-field": ["rl_pyro4_col_m_trdpst_otlw_001"],
  "fetch": ["s2a_fob_abnd_002"],
  "finn-s-folly-hydrona-farm": ["drlct_stmnt_002_hydronafarm_rastarle"],
  "flanagan-s-ravine-aid-shelter": ["flanagan_s_ravine_aid_shelter"],
  "frigid-knot": ["rl_pyro3_outpost_col_s_trdpst_indy_002"],
  "gallete-family-farms": ["gallete_family_farms"],
  "goner-s-deal": ["rl_pyro4_col_s_trdpst_otlw_001"],
  "gonzo": ["s1c_fob_abnd_002"],
  "good-times-temple": ["ugf_goodtimestemple"],
  "greycat-stanton-i-production-complex-b": ["s1_dc_grin_s1pcb"],
  "greycat-stanton-iv-production-complex-a": ["s4_dc_grin_pca"],
  "half-stack": ["s2c_fob_abnd_001"],
  "harper-s-point": ["drlct_stmnt_007_harperspoint_rastarle"],
  "hasbin-hall": ["s4a_fob_abnd_002"],
  "hdof-palomar": ["ugf_hdsf_palomar"],
  "hdpc-cassillo": ["s1_dc_hrst_cassillo"],
  "hdpc-farnesway": ["s1_dc_hrst_farnesway"],
  "hdsf-barnabas": ["ugf_hdsf_barnabas"],
  "hdsf-colfax": ["ugf_hdsf_colfax"],
  "hdsf-hiram": ["ugf_hdsf_hiram"],
  "hdsf-millerand": ["ugf_hdsf_millerand"],
  "hdsf-rufus": ["ugf_hdsf_rufus"],
  "hdsf-sherman": ["ugf_hdsf_sherman"],
  "hdsf-tamar": ["ugf_hdsf_tamar"],
  "hdsf-tompkins": ["ugf_hdsf_tompkins"],
  "hela-s-regret": ["s4_fob_abnd_003"],
  "hospice": ["s2b_fob_abnd_003"],
  "humboldt-mines": ["humboldt_mines"],
  "jackson-s-swap": ["rl_pyro2_col_m_trdp_indy_001"],
  "julep-ravine-aid-shelter": ["julep_ravine_aid_shelter"],
  "jumptown": ["jumptown_jumptown"],
  "kabir-s-post": ["rl_pyro5a_outpost_col_s_trdpst_indy_001"],
  "kant-s-peak": ["s4b_fob_abnd_001"],
  "kelo-bottom": ["s4_fob_abnd_001"],
  "kinder-plots": ["rl_pyro6_col_s_frm_otlw_001"],
  "kosso-basin-aid-shelter": ["kosso_basin_aid_shelter"],
  "kudre-ore": ["kudre_ore"],
  "last-day": ["s3a_fob_abnd_004"],
  "last-ditch": ["rl_pyro2_col_m_mng_otlw_002"],
  "last-landings": ["rl_pyro6_col_m_scrp_otlw_001"],
  "launch-pad": ["ugf_launchpad"],
  "lorville-outskirts": ["tt_rctrk_sfce_st1_lvg"],
  "lost-and-found": ["ugf_lostandfound"],
  "loveridge-mineral-reserve": ["loveridge_mineral_reserve"],
  "lowdown": ["s1_fob_abnd_001"],
  "mainline": ["s2c_fob_abnd_003"],
  "microtech-logistics-depot-s4ld01": ["s4_dc_mite_s4ld01"],
  "microtech-logistics-depot-s4ld13": ["s4_dc_mite_s4ld13"],
  "miner-s-lament": ["racing_static_st2c_ghexasteroid"],
  "minlo-spire": ["s2b_fob_abnd_001"],
  "mogote-aid-shelter": ["mogote_aid_shelter"],
  "monox": ["monox"],
  "moreland-hills": ["drlct_stmnt_003_rastarle"],
  "mt-datacenter-2ub-rb9-5": ["mt_datacenter_2ub-rb9-5"],
  "mt-datacenter-4hj-lve-a": ["mt_datacenter_4hj-lve-a"],
  "mt-datacenter-8fk-q2x-k": ["mt_datacenter_8fk-q2x-k"],
  "mt-datacenter-kh3-aae-l": ["mt_datacenter_kh3-aae-l"],
  "mt-datacenter-l8p-juc-8-offline": ["mt_datacenter_l8p-juc-8__offline_"],
  "mt-datacenter-qvx-j88-j": ["mt_datacenter_qvx-j88-j"],
  "mt-datacenter-tmg-xev-2": ["mt_datacenter_tmg-xev-2"],
  "mt-opcenter-tli-4": ["mt_opcenter_tli-4"],
  "nakamura-valley-aid-shelter": ["nakamura_valley_aid_shelter"],
  "narena-s-rest": ["rl_pyro3_col_m_hmstd_indy_001"],
  "nevermind": ["s1c_fob_abnd_001"],
  "nt-999-xv": ["nt-999-xv"],
  "nt-999-xvi": ["nt-999-xvi"],
  "nt-999-xx": ["nt-999-xx"],
  "nt-999-xxii": ["nt-999-xxii"],
  "nuen-waste-management": ["nuen_waste_management"],
  "nuiqsut-emergency-shelter": ["nuiqsut_emergency_shelter"],
  "ostler-s-claim": ["rl_col_s_mng_otlw_001"],
  "outpost-54": ["microtech_53"],
  "picker-s-field": ["drlct_stmnt_003_pickersfield_rastar_le"],
  "point-wain-emergency-shelter": ["point_wain_emergency_shelter"],
  "port-tressler": ["port_tressler"],
  "private-property": ["private_property"],
  "prophet-s-peak": ["rl_pyro5c_col_m_hmstd_indy_001"],
  "prospect-point": ["orison_cluster_hotel_003"],
  "rab-alpha": ["rab-alpha_2397279_7267341"],
  "rab-bravo": ["rab-bravo_16667736_1943130"],
  "rab-charlie": ["rab-charlie_2065992_16091234"],
  "rab-cook": ["rab-cook_60695565_43704353"],
  "rab-delta": ["rab-delta_171296_66434"],
  "rab-echo": ["rab-echo_353564_121735"],
  "rab-foxtrot": ["rab-foxtrot_28675978_871169"],
  "rab-gulf": ["rab-gulf_13170037_24082353"],
  "rab-helio": ["rab-helio_82729_4648994"],
  "rab-ignition": ["rab-ignition_12174305_12999016"],
  "rab-ion": ["rab-ion_49285578_48833002"],
  "rab-jak": ["rab-jak_9390560_7784318"],
  "rab-kilo": ["rab-kilo_10824060_14056149"],
  "rab-lamda": ["rab-lamda_277084_192940"],
  "rab-lynx": ["rab-lynx_54263920_39328896"],
  "rab-mat": ["rab-mat_39514923_21287501"],
  "rab-november": ["rab-november_8277938_6188230"],
  "rab-over": ["rab-over_317961_256234"],
  "rab-point": ["rab-point_4071415_282939"],
  "rab-quagmire": ["rab-quagmire_11792992_6960021"],
  "rab-roth": ["rab-roth_24900913_12414158"],
  "rab-sierra": ["rab-sierra_4105565_1422457"],
  "rab-tung": ["rab-tung_3169831_8674035"],
  "rab-ultra": ["rab-ultra_28205938_33394767"],
  "rab-victory": ["rab-victory_3911654_2699355"],
  "rab-whiskey": ["rab-whiskey_8381284_17697591"],
  "rab-xeno": ["rab-xeno_27698632_23694578"],
  "rab-york": ["rab-york_943081_13859192"],
  "rab-zeta": ["rab-zeta_2913058_4029279"],
  "rappel": ["drlct_stmnt_006_rappel_rastar_le"],
  "raven-s-roost": ["jumptown_ravensroost"],
  "rayari-anvik-research-outpost": ["rayari_anvik_research_outpost"],
  "rayari-deltana-research-outpost": ["rayari_deltana_research_outpost"],
  "rayari-kaltag-research-outpost": ["rayari_kaltag_research_outpost"],
  "razor-s-edge": ["drlct_stmnt_001_rastarle"],
  "reclamation-and-disposal-orinth": ["reclamation___disposal_orinth"],
  "regiment-downs": ["s4a_fob_abnd_003"],
  "rico-s-remains": ["s1_fob_abnd_003"],
  "rock-bottom": ["s3a_fob_abnd_001"],
  "rolo-s-crater": ["s2c_fob_abnd_002"],
  "rough-landing": ["rl_pyro6_col_s_trdpst_otlw_001"],
  "rustville": ["rl_pyro1_col_m_scrp_out_001"],
  "sacren-s-plot": ["rl_pyro4_col_m_trdpst_indy_001"],
  "sakura-sun-goldenrod-workcenter": ["s4_dc_sasu_goldenrod"],
  "sakura-sun-magnolia-workcenter": ["s1_dc_sasu_magnolia"],
  "scarper-s-turn": ["rl_pyro6_col_m_frm_otlw_001"],
  "scuttle": ["s3b_fob_abnd_002"],
  "security-post-criska": ["ugf_sp_criska"],
  "security-post-dipur": ["ugf_sp_dipur"],
  "security-post-kareah": ["security_post_kareah"],
  "security-post-lespin": ["ugf_sp_lespin"],
  "security-post-moluto": ["ugf_sp_moluto"],
  "security-post-opal": ["ugf_sp_opal"],
  "security-post-prashad": ["ugf_sp_prashad"],
  "security-post-thaquray": ["ugf_sp_thaquray"],
  "security-post-wan": ["ugf_sp_wan"],
  "seer-s-canyon": ["rl_pyro5b_col_m_scrp_otlw_001"],
  "seraphim-station": ["seraphim_station"],
  "shadowfall": ["rl_pyro3_col_m_hmstd_otlw_001"],
  "shady-glen-farms": ["shady_glen_farms"],
  "shanks": ["s4c_fob_abnd_001"],
  "shepherd-s-rest": ["rl_pyro3_col_m_frm_indy_001"],
  "shubin-mining-facility-sal-2": ["shubin_mining_facility_sal-2"],
  "shubin-mining-facility-sal-5": ["shubin_mining_facility_sal-5"],
  "shubin-mining-facility-sm0-10": ["shubin_mining_facility_sm0-10"],
  "shubin-mining-facility-sm0-13": ["shubin_mining_facility_sm0-13"],
  "shubin-mining-facility-sm0-18": ["shubin_mining_facility_sm0-18"],
  "shubin-mining-facility-sm0-22": ["shubin_mining_facility_sm0-22"],
  "shubin-processing-facility-spal-12": ["shubin_processing_facility_spal-12"],
  "shubin-processing-facility-spal-16": ["shubin_processing_facility_spal-16"],
  "shubin-processing-facility-spal-21": ["shubin_processing_facility_spal-21"],
  "shubin-processing-facility-spal-3": ["shubin_processing_facility_spal-3"],
  "shubin-processing-facility-spal-7": ["shubin_processing_facility_spal-7"],
  "shubin-processing-facility-spal-9": ["shubin_processing_facility_spal-9"],
  "shubin-processing-facility-spmc-10": ["shubin_processing_facility_spmc-10"],
  "smokestack": ["s1a_fob_abnd_002"],
  "stag-s-rut": ["rl_pyro1_col_s_mng_indy_001"],
  "stone-s-throw": ["s2a_fob_abnd_001"],
  "stonetree": ["rl_pyro6_col_s_hmstd_otlw_001"],
  "sunset-mesa": ["rl_pyro2_col_m_scrp_indy_001"],
  "talarine-divide-aid-shelter": ["talarine_divide_aid_shelter"],
  "tamdon-plains-aid-shelter": ["tamdon_plains_aid_shelter"],
  "teddy-s-playhouse": ["ugf_teddysplayhouse"],
  "the-barrens": ["s4_fob_abnd_004"],
  "the-dregs": ["s1a_fob_abnd_001"],
  "the-garden": ["ugf_thegarden"],
  "the-golden-riviera": ["rl_pyro3_col_m_trdpst_otlw_006"],
  "the-grove": ["s1b_fob_abnd_002"],
  "the-hollows": ["s2a_fob_abnd_003"],
  "the-icebreaker": ["racing_static_st4c_icebreaker"],
  "the-necropolis": ["the_necropolis"],
  "the-orphanage": ["the_orphanage"],
  "the-pit": ["ugf_thepit"],
  "the-shades": ["s1d_fob_abnd_002"],
  "the-sky-scraper": ["racing_static_st3_xgrclubtrack"],
  "the-yard": ["rl_pyro3_col_s_frm_otlw_002"],
  "thimblerig": ["s1d_fob_abnd_001"],
  "tpf": ["ugf_tpf"],
  "tram-and-myers-mining": ["tram___myers_mining"],
  "tremonte": ["s4b_fob_abnd_002"],
  "trilo": ["s1_fob_abnd_002"],
  "utopia": ["ugf_utopia"],
  "wailing-rock": ["s2b_fob_abnd_002"],
  "washout": ["s3b_fob_abnd_003"],
  "wheeler-s": ["ugf_wheelers"],
  "wiley-flats": ["s3b_fob_abnd_004"],
  "windfall": ["rl_pyro3_col_s_scrp_otlw_002"],
  "wolf-point-aid-shelter": ["wolf_point_aid_shelter"],
  "world-s-end": ["s3a_fob_abnd_002"],
  "yadar-valley": ["rctrk_sfce_st2b_atmo01_ld"],
  "yang-s-place": ["rl_pyro2_col_s_mng_indy_001"],
  "zephyr-windmill": ["drlct_stmnt_005_windmill_rastarle"]
};

// shared/places/game-names.ts
var GAME_NAMES = {
  "afterlife": ["Stanton2c_Afterlife"],
  "arccorp-mining-area-045": ["Stanton3b_ArcCorp_Area045"],
  "arccorp-mining-area-048": ["Stanton3b_ArcCorp_Area048"],
  "arccorp-mining-area-056": ["Stanton3b_ArcCorp_Area056"],
  "arccorp-mining-area-061": ["Stanton3b_ArcCorp_Area061"],
  "arccorp-mining-area-141": ["Stanton2b_ArcCorpMining_Area141"],
  "arccorp-mining-area-157": ["Stanton2c_ArcCorpMining_Area157"],
  "arccorp-processing-center-115": ["Stanton3b_UGF_ArcCorpProcessingCenter115"],
  "arccorp-processing-center-123": ["Stanton3b_UGF_ArcCorpProcessingCenter123"],
  "arccorp-security-post-011": ["Stanton3a_ArcCorpSecurityPost011"],
  "arccorp-security-post-017": ["Stanton3a_ArcCorpSecurityPost017"],
  "arccorp-security-post-024": ["Stanton3a_ArcCorpSecurityPost024"],
  "arccorp-security-post-029": ["Stanton3a_ArcCorpSecurityPost029"],
  "arccorp-security-post-033": ["Stanton3a_ArcCorpSecurityPost033"],
  "arccorp-security-post-038": ["Stanton3a_ArcCorpSecurityPost038"],
  "arccorp-security-post-042": ["Stanton3a_ArcCorpSecurityPost042"],
  "arccorp-security-post-045": ["Stanton3a_ArcCorpSecurityPost045"],
  "arccorp-security-post-052": ["Stanton3a_ArcCorpSecurityPost052"],
  "arccorp-security-post-059": ["Stanton3a_ArcCorpSecurityPost059"],
  "arccorp-security-post-060": ["Stanton3a_ArcCorpSecurityPost060"],
  "arccorp-security-post-066": ["Stanton3b_ArcCorpSecurityPost066"],
  "arccorp-security-post-074": ["Stanton3b_ArcCorpSecurityPost074"],
  "arccorp-security-post-078": ["Stanton3b_ArcCorpSecurityPost078"],
  "arccorp-security-post-087": ["Stanton3b_ArcCorpSecurityPost087"],
  "arccorp-security-post-089": ["Stanton3b_ArcCorpSecurityPost089"],
  "arccorp-security-post-092": ["Stanton3b_ArcCorpSecurityPost092"],
  "arccorp-security-post-108": ["Stanton3b_ArcCorpSecurityPost108"],
  "arccorp-security-post-111": ["Stanton3b_ArcCorpSecurityPost111"],
  "area18": ["Stanton3_Area18"],
  "arid-reach": ["Pyro2_Outpost_col_s_trdpst_otlw_001"],
  "ashburn-channel-aid-shelter": ["Stanton2a_EMShelter_AshburnChannel"],
  "ashland": ["Pyro5a_Outpost_col_m_trdpst_otlw_001"],
  "aston-ridge-aid-shelter": ["Stanton2c_EMShelter_AstonRidge"],
  "astor-s-clearing": ["Stanton4_AstorsClearing"],
  "barton-flats-aid-shelter": ["Stanton1b_EMShelter_Prison"],
  "benson-mining-outpost": ["Stanton2c_IndyMiner_BensonMining"],
  "blackrock-exchange": ["Pyro6_Outpost_col_s_trdpst_indy_001"],
  "bountiful-harvest-hydroponics": ["Stanton2b_IndyFarmer_BountifulHarvest"],
  "brio-s-breaker-yard": ["Stanton2b_JunkSite_BriosBreakerYard"],
  "buckets": ["Stanton3a_UGF_Buckets"],
  "bud-s-growery": ["Stanton4c_IndyFarm_BudsGrowery"],
  "bueno-ravine": ["Pyro3_Outpost_col_m_mng_indy_001"],
  "bullock-s-reach": ["Pyro6_Outpost_col_s_frm_indy_001"],
  "calhoun-pass-emergency-shelter": ["Stanton4_EMShelter_CalhounPass"],
  "canard-view": ["Pyro6_Outpost_col_m_trdpst_indy_001"],
  "carver-s-ridge": ["Pyro3_Outpost_col_s_mng_otlw_001"],
  "chawla-s-beach": ["Pyro4_Outpost_col_m_scrp_indy_001"],
  "clear-view-emergency-shelter": ["Stanton4_EMShelter_ClearView"],
  "connor-s": ["Stanton2c_Connor_s"],
  "covalex-distribution-centre-s1dc06": ["Stanton1_DistributionCentre_Covalex_S1DC06"],
  "covalex-distribution-centre-s4dc05": ["Stanton4_DistributionCentre_Covalex_S4DC05"],
  "cry-astro-processing-plant-19-02": ["Stanton4_DistributionCentre_Astro_Plant19-02"],
  "cry-astro-processing-plant-34-12": ["Stanton4_DistributionCentre_Astro_Plant34-12"],
  "cutter-s-rig-ocean-forge": ["Stanton1_CuttersRig"],
  "deakins-research-outpost": ["Stanton2c_RayariHydro_DeakinsResearch"],
  "derelict-outpost-adir": ["Pyro5c_Outpost_col_s_drlct_otpst_occ_001"],
  "derelict-outpost-fuego": ["Pyro5e_Outpost_col_s_drlct_otpst_occ_001"],
  "derelict-outpost-ignis": ["Pyro5a_Outpost_col_m_drlct_otpst_occ_001"],
  "derelict-outpost-vatra": ["Pyro5b_Outpost_col_m_drlct_otpst_occ_001"],
  "derelict-outpost-vuur": ["Pyro5f_Outpost_col_s_drlct_otpst_occ_001"],
  "devlin-scrap-and-salvage": ["Stanton4c_Junksite_DelvinScrapAndSalvage"],
  "dinger-s-depot": ["Pyro4_Outpost_col_xs_dpt_otlw_001"],
  "dunboro": ["Stanton4_Dunboro"],
  "dunlow-ridge-aid-shelter": ["Stanton2b_EMShelter_DunlowRidge"],
  "dupree-industrial-manufacturing-facility": ["Stanton1_DistributionCentre_DupreeIndustrial_ManufacturingFacility"],
  "eager-flats-aid-shelter": ["Stanton2b_EMShelter_EagerFlats"],
  "elsewhere": ["Stanton3a_UGF_Elsewhere"],
  "fallow-field": ["Pyro4_Outpost_col_m_trdpst_otlw_001"],
  "farro-data-center-i": ["Pyro4_ASD_DF_FarroDataCenter_1"],
  "farro-data-center-ii": ["Pyro4_ASD_DF_FarroDataCenter_2"],
  "farro-data-center-iii": ["Pyro4_ASD_DF_FarroDataCenter_3"],
  "farro-data-center-iv": ["Pyro4_ASD_DF_FarroDataCenter_4"],
  "farro-data-center-ix": ["Pyro4_ASD_DF_FarroDataCenter_9"],
  "farro-data-center-v": ["Pyro4_ASD_DF_FarroDataCenter_5"],
  "farro-data-center-vi": ["Pyro4_ASD_DF_FarroDataCenter_6"],
  "farro-data-center-vii": ["Pyro4_ASD_DF_FarroDataCenter_7"],
  "farro-data-center-viii": ["Pyro4_ASD_DF_FarroDataCenter_8"],
  "farro-data-center-x": ["Pyro4_ASD_DF_FarroDataCenter_10"],
  "feo-canyon-depot": ["Pyro5d_Outpost_col_xs_dpt_otlw_001"],
  "finn-s-folly-hydrona-farm": ["Stanton1_FinnsFolly"],
  "flanagan-s-ravine-aid-shelter": ["Stanton2a_EMShelter_FlanagansRavine"],
  "frigid-knot": ["Pyro3_Outpost_col_s_tsrpst_indy_002"],
  "frostbite": ["Stanton4_Frostbite"],
  "gallete-family-farms": ["Stanton2a_IndyFarmer_GalleteFamily"],
  "goner-s-deal": ["Pyro4_Outpost_col_s_trdpst_otlw_001"],
  "good-times-temple": ["Stanton3b_UGF_GoodTimesTemple"],
  "gray-gardens-depot": ["Pyro1_Outpost_col_xs_dpt_otlw_001"],
  "greycat-stanton-i-production-complex-b": ["Stanton1_DistributionCentre_Greycat_ComplexB"],
  "greycat-stanton-iv-production-complex-a": ["Stanton4_DistributionCentre_Greycat_ComplexA"],
  "harper-s-point": ["Stanton4_HarpersPoint"],
  "hdms-anderson": ["Stanton1b_HurdynMining_HDMSAnderson"],
  "hdms-bezdek": ["Stanton1a_HurdynMining_HDMSBezdek"],
  "hdms-edmond": ["Stanton1_HurdynMining_HDMSEdmond"],
  "hdms-hadley": ["Stanton1_HurdynMining_HDMSHadley"],
  "hdms-hahn": ["Stanton1c_HurdynMining_HDMSHahn"],
  "hdms-lathan": ["Stanton1a_HurdynMining_HDMSLathan"],
  "hdms-norgaard": ["Stanton1b_HurdynMining_HDMSNorgaard"],
  "hdms-oparei": ["Stanton1_HurdynMining_HDMSOparei"],
  "hdms-perlman": ["Stanton1c_HurdynMining_HDMSPerlman"],
  "hdms-pinewood": ["Stanton1_HurdynMining_HDMSPinewood"],
  "hdms-ryder": ["Stanton1d_HurdynMining_HDMSRyder"],
  "hdms-stanhope": ["Stanton1_HurdynMining_HDMSStanhope"],
  "hdms-thedus": ["Stanton1_HurdynMining_HDMSThedus"],
  "hdms-woodruff": ["Stanton1d_HurdynMining_HDMSWoodruff"],
  "hdof-palomar": ["Stanton1_UGF_HDOFPalomar"],
  "hdpc-cassillo": ["Stanton1_DistributionCentre_Hurston_Cassillo"],
  "hdpc-farnesway": ["Stanton1_DistributionCentre_Hurston_Farnesway"],
  "hdrso-baier": ["Stanton1_UGF_HDRSO-Baier"],
  "hdrso-bardie": ["Stanton1_UGF_HDRSO-Bardie"],
  "hdrso-bersch": ["Stanton1_UGF_HDRSO-Bersch"],
  "hdrso-bowes": ["Stanton1_UGF_HDRSO-Bowes"],
  "hdrso-brel": ["Stanton1_UGF_HDRSO-Brel"],
  "hdrso-cronshaw": ["Stanton1_UGF_HDRSO-Cronshaw"],
  "hdrso-foster": ["Stanton1_UGF_HDRSO-Foster"],
  "hdrso-franz": ["Stanton1_UGF_HDRSO-Franz"],
  "hdrso-giblin": ["Stanton1_UGF_HDRSO-Giblin"],
  "hdrso-hosley": ["Stanton1_UGF_HDRSO-Hosley"],
  "hdrso-malloy": ["Stanton1_UGF_HDRSO-Malloy"],
  "hdrso-marling": ["Stanton1_UGF_HDRSO-Marling"],
  "hdrso-mckuen": ["Stanton1_UGF_HDRSO-McKuen"],
  "hdrso-newman": ["Stanton1_UGF_HDRSO-Newman"],
  "hdrso-olliff": ["Stanton1_UGF_HDRSO-Olliff"],
  "hdrso-pearce": ["Stanton1_UGF_HDRSO-Pearce"],
  "hdrso-sheppard": ["Stanton1_UGF_HDRSO-Sheppard"],
  "hdrso-simms": ["Stanton1_UGF_HDRSO-Simms"],
  "hdrso-stott": ["Stanton1_UGF_HDRSO-Stott"],
  "hdrso-tillman": ["Stanton1_UGF_HDRSO-Tillman"],
  "hdrso-walker": ["Stanton1_UGF_HDRSO-Walker"],
  "hdrso-wyatt": ["Stanton1_UGF_HDRSO-Wyatt"],
  "hdsf-adlai": ["Stanton1_UGF_HDSFAdlai"],
  "hdsf-barnabas": ["Stanton1_UGF_HDSFBarnabas"],
  "hdsf-breckinridge": ["Stanton1_UGF_HDSFBreckinridge"],
  "hdsf-colfax": ["Stanton1_UGF_HDSFColfax"],
  "hdsf-damaris": ["Stanton1_UGF_HDSFDamaris"],
  "hdsf-elbridge": ["Stanton1_UGF_HDSFElbridge"],
  "hdsf-hendricks": ["Stanton1_UGF_HDSFHendricks"],
  "hdsf-hiram": ["Stanton1_UGF_HDSFHiram"],
  "hdsf-hobart": ["Stanton1_UGF_HDSFHobart"],
  "hdsf-ishmael": ["Stanton1_UGF_HDSFIshmael"],
  "hdsf-millerand": ["Stanton1_UGF_HDSFMillerand"],
  "hdsf-rufus": ["Stanton1_UGF_HDSFRufus"],
  "hdsf-sherman": ["Stanton1_UGF_HDSFSherman"],
  "hdsf-tamar": ["Stanton1_UGF_HDSFTamar"],
  "hdsf-tompkins": ["Stanton1_UGF_HDSFTompkins"],
  "hdsf-zacharias": ["Stanton1_UGF_HDSFZacharias"],
  "hickes-research-outpost": ["Stanton2a_RayariHydro_HickesResearch"],
  "humboldt-mines": ["Stanton3a_IndyMine_HumboldtMines"],
  "jackson-s-swap": ["Pyro2_Outpost_col_m_trdp_indy_001"],
  "julep-ravine-aid-shelter": ["Stanton2a_EMShelter_JulepRavine"],
  "kabir-s-post": ["Pyro5a_Outpost_col_s_trdpst_indy_001"],
  "kinder-plots": ["Pyro6_Outpost_col_s_frm_otlw_001"],
  "kosso-basin-aid-shelter": ["Stanton2c_EMShelter_KossoBasin"],
  "kudre-ore": ["Stanton2b_IndyMiner_KudreOre"],
  "last-ditch": ["pyro2_outpost_col_m_mng_otlw_002"],
  "last-landings": ["Pyro6_Outpost_col_m_scrp_otlw_001"],
  "launch-pad": ["Stanton3a_UGF_LaunchPad"],
  "lazarus-complex-phoenix-i": ["Pyro1_ASD_RF_LazarusComplex_Phoenix_1A"],
  "lazarus-complex-phoenix-ii": ["Pyro1_ASD_RF_LazarusComplex_Phoenix_1B"],
  "lazarus-complex-phoenix-iii": ["Pyro1_ASD_RF_LazarusComplex_Phoenix_1C"],
  "lazarus-complex-tithonus-i": ["Pyro1_ASD_RF_LazarusComplex_Tithonus_2A"],
  "lazarus-complex-tithonus-ii": ["Pyro1_ASD_RF_LazarusComplex_Tithonus_2B"],
  "lazarus-complex-tithonus-iii": ["Pyro1_ASD_RF_LazarusComplex_Tithonus_2C"],
  "lorville": ["Stanton1_Lorville"],
  "lost-and-found": ["Stanton3b_UGF_LostandFound"],
  "loveridge-mineral-reserve": ["Stanton3a_IndyMine_LoveridgeReserve"],
  "ludlow-garagetown": ["Stanton1_Ludlow"],
  "maker-s-point": ["Stanton1_MakersPoint"],
  "microtech-logistics-depot-s4ld01": ["Stanton4_DistributionCentre_microTech_S4LD01"],
  "microtech-logistics-depot-s4ld13": ["Stanton4_DistributionCentre_microTech_S4LD13"],
  "mogote-aid-shelter": ["Stanton2a_EMShelter_Mogote"],
  "mt-datacenter-2ub-rb9-5": ["Stanton4_UGF_MTDataCenter_2UBRB95"],
  "mt-datacenter-4hj-lve-a": ["Stanton4_UGF_MTDataCenter_4HJLVEA"],
  "mt-datacenter-5wq-r2v-c": ["Stanton4_UGF_MTDataCenter_5WQR2VC"],
  "mt-datacenter-8fk-q2x-k": ["Stanton4_UGF_MTDataCenter_8FKQ2XK"],
  "mt-datacenter-d79-ecg-r": ["Stanton4_UGF_MTDataCenter_D79ECGR"],
  "mt-datacenter-e2q-nsg-y": ["Stanton4_UGF_MTDataCenter_E2QNSGY"],
  "mt-datacenter-kh3-aae-l": ["Stanton4_UGF_MTDataCenterKH3AAEL"],
  "mt-datacenter-l8p-juc-8-offline": ["Stanton4_UGF_MTDataCenterL8PJUC8"],
  "mt-datacenter-qvx-j88-j": ["Stanton4_UGF_MTDataCenter_QVXJ88J"],
  "mt-datacenter-tmg-xev-2": ["Stanton4_UGF_MTDataCenter_TMGXEV2"],
  "mt-opcenter-tli-4": ["Stanton4_UGF_NewUGF_1", "Stanton4_UGF_NewUGF_10", "Stanton4_UGF_NewUGF_11", "Stanton4_UGF_NewUGF_12", "Stanton4_UGF_NewUGF_2", "Stanton4_UGF_NewUGF_3", "Stanton4_UGF_NewUGF_4", "Stanton4_UGF_NewUGF_5", "Stanton4_UGF_NewUGF_6", "Stanton4_UGF_NewUGF_7", "Stanton4_UGF_NewUGF_8", "Stanton4_UGF_NewUGF_9"],
  "mt-securitycenter-4hj-lve-a": ["Stanton4_MTSecurityCenter4HJ-LVE-A"],
  "mt-securitycenter-6ee-gvh-9": ["Stanton4a_UGF_MTSecurityCenter6EE-GVH-9"],
  "mt-securitycenter-9pl-q42-k": ["Stanton4_MTSecurityCenter9PL-Q42-K"],
  "mt-securitycenter-9wb-hv7-p": ["Stanton4_MTSecurityCenter9WB-HV7-P"],
  "mt-securitycenter-bh5-keh-6": ["Stanton4_MTSecurityCenterBH5-KEH-6"],
  "mt-securitycenter-ctb-b3u-1": ["Stanton4a_UGF_MTSecurityCenterCTB-B3U-1"],
  "mt-securitycenter-d66-crw-f": ["Stanton4_MTSecurityCenterD66-CRW-F"],
  "mt-securitycenter-drc-f2s-6": ["Stanton4_MTSecurityCenterDRC-F2S-6"],
  "mt-securitycenter-dxc-25g-l": ["Stanton4a_UGF_MTSecurityCenterDXC-25G-L"],
  "mt-securitycenter-e6c-brt-m": ["Stanton4_MTSecurityCenterE6C-BRT-M"],
  "mt-securitycenter-fq5-urx-8": ["Stanton4a_UGF_MTSecurityCenterFQ5-URX-8"],
  "mt-securitycenter-gws-nm3-e": ["Stanton4_MTSecurityCenterGWS-NM3-E"],
  "mt-securitycenter-h36-ybg-r": ["Stanton4a_UGF_MTSecurityCenterH36-YBG-R"],
  "mt-securitycenter-jwb-d9l-4": ["Stanton4a_UGF_MTSecurityCenterJWB-D9L-4"],
  "mt-securitycenter-kws-gpz-5": ["Stanton4a_UGF_MTSecurityCenterKWS-GPZ-5"],
  "mt-securitycenter-oee-5rg-5": ["Stanton4_MTSecurityCenterOEE-5RG-5"],
  "mt-securitycenter-plm-9yw-q": ["Stanton4a_UGF_MTSecurityCenterPLM-9YW-Q"],
  "mt-securitycenter-slp-vc3-w": ["Stanton4_MTSecurityCenterSLP-VC3-W"],
  "mt-securitycenter-vd9-87r-p": ["Stanton4a_UGF_MTSecurityCenterVD9-87R-P"],
  "mt-securitycenter-xgt-33w-7": ["Stanton4_MTSecurityCenterXGT-33W-7"],
  "nakamura-valley-aid-shelter": ["Stanton2c_EMShelter_NakamuraValley"],
  "narena-s-rest": ["Pyro3_Outpost_col_m_hmstd_indy_001"],
  "new-babbage": ["Stanton4_NewBabbage"],
  "nuen-waste-management": ["Stanton2b_Stash_NuenWasteManagement"],
  "nuiqsut-emergency-shelter": ["Stanton4_EMShelter_Nuisquat"],
  "onyx-facility-s1a1": ["Stanton1a_ASD_Delve_Facility_001"],
  "onyx-facility-s1a10": ["Stanton1a_ASD_Delve_Facility_010"],
  "onyx-facility-s1a2": ["Stanton1a_ASD_Delve_Facility_002"],
  "onyx-facility-s1a3": ["Stanton1a_ASD_Delve_Facility_003"],
  "onyx-facility-s1a4": ["Stanton1a_ASD_Delve_Facility_004"],
  "onyx-facility-s1a5": ["Stanton1a_ASD_Delve_Facility_005"],
  "onyx-facility-s1a6": ["Stanton1a_ASD_Delve_Facility_006"],
  "onyx-facility-s1a7": ["Stanton1a_ASD_Delve_Facility_007"],
  "onyx-facility-s1a8": ["Stanton1a_ASD_Delve_Facility_008"],
  "onyx-facility-s1a9": ["Stanton1a_ASD_Delve_Facility_009"],
  "onyx-facility-s1b1": ["Stanton1b_ASD_Delve_Facility_001"],
  "onyx-facility-s1b10": ["Stanton1b_ASD_Delve_Facility_010"],
  "onyx-facility-s1b2": ["Stanton1b_ASD_Delve_Facility_002"],
  "onyx-facility-s1b3": ["Stanton1b_ASD_Delve_Facility_003"],
  "onyx-facility-s1b4": ["Stanton1b_ASD_Delve_Facility_004"],
  "onyx-facility-s1b5": ["Stanton1b_ASD_Delve_Facility_005"],
  "onyx-facility-s1b6": ["Stanton1b_ASD_Delve_Facility_006"],
  "onyx-facility-s1b7": ["Stanton1b_ASD_Delve_Facility_007"],
  "onyx-facility-s1b8": ["Stanton1b_ASD_Delve_Facility_008"],
  "onyx-facility-s1b9": ["Stanton1b_ASD_Delve_Facility_009"],
  "onyx-facility-s1c1": ["Stanton1c_ASD_Delve_Facility_001"],
  "onyx-facility-s1c10": ["Stanton1c_ASD_Delve_Facility_010"],
  "onyx-facility-s1c2": ["Stanton1c_ASD_Delve_Facility_002"],
  "onyx-facility-s1c3": ["Stanton1c_ASD_Delve_Facility_003"],
  "onyx-facility-s1c4": ["Stanton1c_ASD_Delve_Facility_004"],
  "onyx-facility-s1c5": ["Stanton1c_ASD_Delve_Facility_005"],
  "onyx-facility-s1c6": ["Stanton1c_ASD_Delve_Facility_006"],
  "onyx-facility-s1c7": ["Stanton1c_ASD_Delve_Facility_007"],
  "onyx-facility-s1c8": ["Stanton1c_ASD_Delve_Facility_008"],
  "onyx-facility-s1c9": ["Stanton1c_ASD_Delve_Facility_009"],
  "onyx-facility-s1d1": ["Stanton1d_ASD_Delve_Facility_001"],
  "onyx-facility-s1d10": ["Stanton1d_ASD_Delve_Facility_010"],
  "onyx-facility-s1d2": ["Stanton1d_ASD_Delve_Facility_002"],
  "onyx-facility-s1d3": ["Stanton1d_ASD_Delve_Facility_003"],
  "onyx-facility-s1d4": ["Stanton1d_ASD_Delve_Facility_004"],
  "onyx-facility-s1d5": ["Stanton1d_ASD_Delve_Facility_005"],
  "onyx-facility-s1d6": ["Stanton1d_ASD_Delve_Facility_006"],
  "onyx-facility-s1d7": ["Stanton1d_ASD_Delve_Facility_007"],
  "onyx-facility-s1d8": ["Stanton1d_ASD_Delve_Facility_008"],
  "onyx-facility-s1d9": ["Stanton1d_ASD_Delve_Facility_009"],
  "onyx-facility-s2a1": ["Stanton2a_ASD_Delve_Facility_001"],
  "onyx-facility-s2a10": ["Stanton2a_ASD_Delve_Facility_010"],
  "onyx-facility-s2a2": ["Stanton2a_ASD_Delve_Facility_002"],
  "onyx-facility-s2a3": ["Stanton2a_ASD_Delve_Facility_003"],
  "onyx-facility-s2a4": ["Stanton2a_ASD_Delve_Facility_004"],
  "onyx-facility-s2a5": ["Stanton2a_ASD_Delve_Facility_005"],
  "onyx-facility-s2a6": ["Stanton2a_ASD_Delve_Facility_006"],
  "onyx-facility-s2a7": ["Stanton2a_ASD_Delve_Facility_007"],
  "onyx-facility-s2a8": ["Stanton2a_ASD_Delve_Facility_008"],
  "onyx-facility-s2a9": ["Stanton2a_ASD_Delve_Facility_009"],
  "onyx-facility-s2b1": ["Stanton2b_ASD_Delve_Facility_001"],
  "onyx-facility-s2b10": ["Stanton2b_ASD_Delve_Facility_010"],
  "onyx-facility-s2b2": ["Stanton2b_ASD_Delve_Facility_002"],
  "onyx-facility-s2b3": ["Stanton2b_ASD_Delve_Facility_003"],
  "onyx-facility-s2b4": ["Stanton2b_ASD_Delve_Facility_004"],
  "onyx-facility-s2b5": ["Stanton2b_ASD_Delve_Facility_005"],
  "onyx-facility-s2b6": ["Stanton2b_ASD_Delve_Facility_006"],
  "onyx-facility-s2b7": ["Stanton2b_ASD_Delve_Facility_007"],
  "onyx-facility-s2b8": ["Stanton2b_ASD_Delve_Facility_008"],
  "onyx-facility-s2b9": ["Stanton2b_ASD_Delve_Facility_009"],
  "onyx-facility-s2c1": ["Stanton2c_ASD_Delve_Facility_001"],
  "onyx-facility-s2c10": ["Stanton2c_ASD_Delve_Facility_010"],
  "onyx-facility-s2c2": ["Stanton2c_ASD_Delve_Facility_002"],
  "onyx-facility-s2c3": ["Stanton2c_ASD_Delve_Facility_003"],
  "onyx-facility-s2c4": ["Stanton2c_ASD_Delve_Facility_004"],
  "onyx-facility-s2c5": ["Stanton2c_ASD_Delve_Facility_005"],
  "onyx-facility-s2c6": ["Stanton2c_ASD_Delve_Facility_006"],
  "onyx-facility-s2c7": ["Stanton2c_ASD_Delve_Facility_007"],
  "onyx-facility-s2c8": ["Stanton2c_ASD_Delve_Facility_008"],
  "onyx-facility-s2c9": ["Stanton2c_ASD_Delve_Facility_009"],
  "onyx-facility-s3a1": ["Stanton3a_ASD_Delve_Facility_001"],
  "onyx-facility-s3a10": ["Stanton3a_ASD_Delve_Facility_010"],
  "onyx-facility-s3a2": ["Stanton3a_ASD_Delve_Facility_002"],
  "onyx-facility-s3a3": ["Stanton3a_ASD_Delve_Facility_003"],
  "onyx-facility-s3a4": ["Stanton3a_ASD_Delve_Facility_004"],
  "onyx-facility-s3a5": ["Stanton3a_ASD_Delve_Facility_005"],
  "onyx-facility-s3a6": ["Stanton3a_ASD_Delve_Facility_006"],
  "onyx-facility-s3a7": ["Stanton3a_ASD_Delve_Facility_007"],
  "onyx-facility-s3a8": ["Stanton3a_ASD_Delve_Facility_008"],
  "onyx-facility-s3a9": ["Stanton3a_ASD_Delve_Facility_009"],
  "onyx-facility-s3b1": ["Stanton3b_ASD_Delve_Facility_001"],
  "onyx-facility-s3b10": ["Stanton3b_ASD_Delve_Facility_010"],
  "onyx-facility-s3b2": ["Stanton3b_ASD_Delve_Facility_002"],
  "onyx-facility-s3b3": ["Stanton3b_ASD_Delve_Facility_003"],
  "onyx-facility-s3b4": ["Stanton3b_ASD_Delve_Facility_004"],
  "onyx-facility-s3b5": ["Stanton3b_ASD_Delve_Facility_005"],
  "onyx-facility-s3b6": ["Stanton3b_ASD_Delve_Facility_006"],
  "onyx-facility-s3b7": ["Stanton3b_ASD_Delve_Facility_007"],
  "onyx-facility-s3b8": ["Stanton3b_ASD_Delve_Facility_008"],
  "onyx-facility-s3b9": ["Stanton3b_ASD_Delve_Facility_009"],
  "onyx-facility-s4a1": ["Stanton4a_ASD_Delve_Facility_001"],
  "onyx-facility-s4a10": ["Stanton4a_ASD_Delve_Facility_010"],
  "onyx-facility-s4a2": ["Stanton4a_ASD_Delve_Facility_002"],
  "onyx-facility-s4a3": ["Stanton4a_ASD_Delve_Facility_003"],
  "onyx-facility-s4a4": ["Stanton4a_ASD_Delve_Facility_004"],
  "onyx-facility-s4a5": ["Stanton4a_ASD_Delve_Facility_005"],
  "onyx-facility-s4a6": ["Stanton4a_ASD_Delve_Facility_006"],
  "onyx-facility-s4a7": ["Stanton4a_ASD_Delve_Facility_007"],
  "onyx-facility-s4a8": ["Stanton4a_ASD_Delve_Facility_008"],
  "onyx-facility-s4a9": ["Stanton4a_ASD_Delve_Facility_009"],
  "onyx-facility-s4b1": ["Stanton4b_ASD_Delve_Facility_001"],
  "onyx-facility-s4b10": ["Stanton4b_ASD_Delve_Facility_010"],
  "onyx-facility-s4b2": ["Stanton4b_ASD_Delve_Facility_002"],
  "onyx-facility-s4b3": ["Stanton4b_ASD_Delve_Facility_003"],
  "onyx-facility-s4b4": ["Stanton4b_ASD_Delve_Facility_004"],
  "onyx-facility-s4b5": ["Stanton4b_ASD_Delve_Facility_005"],
  "onyx-facility-s4b6": ["Stanton4b_ASD_Delve_Facility_006"],
  "onyx-facility-s4b7": ["Stanton4b_ASD_Delve_Facility_007"],
  "onyx-facility-s4b8": ["Stanton4b_ASD_Delve_Facility_008"],
  "onyx-facility-s4b9": ["Stanton4b_ASD_Delve_Facility_009"],
  "onyx-facility-s4c1": ["Stanton4c_ASD_Delve_Facility_001"],
  "onyx-facility-s4c10": ["Stanton4c_ASD_Delve_Facility_010"],
  "onyx-facility-s4c2": ["Stanton4c_ASD_Delve_Facility_002"],
  "onyx-facility-s4c3": ["Stanton4c_ASD_Delve_Facility_003"],
  "onyx-facility-s4c4": ["Stanton4c_ASD_Delve_Facility_004"],
  "onyx-facility-s4c5": ["Stanton4c_ASD_Delve_Facility_005"],
  "onyx-facility-s4c6": ["Stanton4c_ASD_Delve_Facility_006"],
  "onyx-facility-s4c7": ["Stanton4c_ASD_Delve_Facility_007"],
  "onyx-facility-s4c8": ["Stanton4c_ASD_Delve_Facility_008"],
  "onyx-facility-s4c9": ["Stanton4c_ASD_Delve_Facility_009"],
  "orison": ["Stanton2_Orison"],
  "ostler-s-claim": ["Pyro2_Outpost_col_s_mng_otlw_001"],
  "outpost-54": ["Stanton4_Stash_Outpost54"],
  "picker-s-field": ["Stanton1_PickersField"],
  "point-wain-emergency-shelter": ["Stanton4_EMShelter_PointWain"],
  "private-property": ["Stanton2a_Stash_Unknown_001"],
  "prophet-s-peak": ["Pyro5c_Outpost_col_m_hmstd_indy_001"],
  "prospect-depot": ["Pyro3_Outpost_col_xs_dpt_otlw_001"],
  "rappel": ["Stanton1_Rappel"],
  "rayari-anvik-research-outpost": ["Stanton4a_RayariHydro_Anvik"],
  "rayari-cantwell-research-outpost": ["Stanton4b_RayariHydro_Cantwell"],
  "rayari-deltana-research-outpost": ["Stanton4_RayariHydro_Deltana"],
  "rayari-kaltag-research-outpost": ["Stanton4a_RayariHydro_Kaltag"],
  "rayari-mcgrath-research-outpost": ["Stanton4b_RayariHydro_McGarth"],
  "reclamation-and-disposal-orinth": ["Stanton1_JunkSite_ReclamationAndDisposalOrinth"],
  "rough-landing": ["Pyro6_Outpost_col_s_trdpst_otlw_001"],
  "rustville": ["Pyro1_Outpost_col_m_scrp_otlw_001"],
  "sacren-s-plot": ["Pyro4_Outpost_col_m_trdpst_indy_001"],
  "sakura-sun-goldenrod-workcenter": ["Stanton4_DistributionCentre_SakuraSun_Goldenrod"],
  "sakura-sun-magnolia-workcenter": ["Stanton1_DistributionCentre_SakuraSun_Magnolia"],
  "samson-and-son-s-salvage-yard-old": ["Samson & Son's Salvage Center", "Stanton3b_JunkSite_SamsonSonsSalvageCenter"],
  "scarper-s-turn": ["Pyro6_Outpost_col_m_frm_otlw_001"],
  "security-pos-thasik": ["Stanton2c_SecurityPostHasik"],
  "security-post-awala": ["Stanton2a_Security_Post_Awala"],
  "security-post-birbari": ["Stanton2a_Security_Post_Birbari"],
  "security-post-chilad": ["Stanton2a_Security_Post_Chilad"],
  "security-post-criska": ["Stanton2a__SecurityPostCriska"],
  "security-post-dawu": ["Stanton2b_SecurityPostDawu"],
  "security-post-dipur": ["Stanton2a__SecurityPostDipur"],
  "security-post-erden": ["Stanton2b_SecurityPostErden"],
  "security-post-gandan": ["Stanton2a_Security_Post_Gandan"],
  "security-post-iteke": ["Stanton2c_SecurityPostIteke"],
  "security-post-klipra": ["Stanton2c_SecurityPostKlipra"],
  "security-post-kota": ["Stanton2a_Security_Post_Kota"],
  "security-post-lespin": ["Stanton2a__SecurityPostLespin"],
  "security-post-menian": ["Stanton2b_SecurityPostMenian"],
  "security-post-moka": ["Stanton2c_SecurityPostMoka"],
  "security-post-moluto": ["Stanton2b__SecurityPostMoluto"],
  "security-post-opal": ["Stanton2c_SecurityPostOpal"],
  "security-post-pakote": ["Stanton2a_Security_Post_Pakote"],
  "security-post-peska": ["Stanton2c_SecurityPostPeska"],
  "security-post-prashad": ["Stanton2b__SecurityPostPrashad"],
  "security-post-reawick": ["Stanton2b_SecurityPostReawick"],
  "security-post-saktigar": ["Stanton2a_Security_Post_Saktigar"],
  "security-post-sharga": ["Stanton2a_Security_Post_Sharga"],
  "security-post-tavan": ["Stanton2b_SecurityPostTavan"],
  "security-post-thaquray": ["Stanton2b__SecurityPostThaquray"],
  "security-post-triolet": ["Stanton2c_SecurityPostTriolet"],
  "security-post-ulaga": ["Stanton2b_SecurityPostUlaga"],
  "security-post-walvis": ["Stanton2c_SecurityPostWalvis"],
  "security-post-wan": ["Stanton2c_SecurityPostWan"],
  "security-post-yafa": ["Stanton2b_SecurityPostYafa"],
  "seer-s-canyon": ["Pyro5b_Outpost_col_m_scrp_otlw_001"],
  "shadowfall": ["Pyro3_Outpost_col_m_hmstd_otlw_001"],
  "shady-glen-farms": ["Stanton3b_IndyFarm_ShadyGlenFarms"],
  "shepherd-s-rest": ["Pyro3_Outpost_col_m_frm_indy_001"],
  "shubin-mining-facility-sal-2": ["Stanton3a_Shubin_SAL2"],
  "shubin-mining-facility-sal-5": ["Stanton3a_Shubin_SAL5"],
  "shubin-mining-facility-scd-1": ["Stanton2b_ShubinMining_SCD1"],
  "shubin-mining-facility-sm0-10": ["Stanton4_Shubin_SM0_10"],
  "shubin-mining-facility-sm0-13": ["Stanton4_Shubin_SM0_13"],
  "shubin-mining-facility-sm0-18": ["Stanton4_Shubin_SM0_18"],
  "shubin-mining-facility-sm0-22": ["Stanton4_Shubin_SM0_22"],
  "shubin-mining-facility-smca-6": ["Stanton4a_Shubin_SMCa_6"],
  "shubin-mining-facility-smca-8": ["Stanton4a_Shubin_SMCa_8"],
  "shubin-processing-facility-spal-12": ["Stanton3a_UGF_SPAL12"],
  "shubin-processing-facility-spal-16": ["Stanton3a_UGF_SPAL16"],
  "shubin-processing-facility-spal-21": ["Stanton3a_UGF_SPAL21"],
  "shubin-processing-facility-spal-3": ["Stanton3a_UGF_SPAL3"],
  "shubin-processing-facility-spal-7": ["Stanton3a_UGF_SPAL7"],
  "shubin-processing-facility-spal-9": ["Stanton3a_UGF_SPAL9"],
  "shubin-processing-facility-spmc-10": ["Stanton4a_UGF_ShubinProcessing_SPMC10"],
  "shubin-processing-facility-spmc-11": ["Stanton4a_UGF_ShubinProcessing_SPMC11"],
  "shubin-processing-facility-spmc-14": ["Stanton4a_UGF_ShubinProcessing_SPMC14"],
  "shubin-processing-facility-spmc-3": ["Stanton4a_UGF_ShubinProcessing_SPMC3"],
  "shubin-processing-facility-spmc-5": ["Stanton4a_UGF_ShubinProcessing_SPMC5"],
  "slowburn-depot": ["Pyro2_Outpost_col_m_hmstd_otlw_001", "Pyro2_Outpost_col_xs_dpt_otlw_001"],
  "spmc-1": ["Stanton4a_UGF_ShubinProcessing_SPMC1"],
  "stag-s-rut": ["Pyro1_Outpost_col_s_mng_indy_001"],
  "stonetree": ["Pyro6_Outpost_col_s_hmstd_otlw_001"],
  "sunset-mesa": ["Pyro2_Outpost_col_m_scrp_indy_001"],
  "talarine-divide-aid-shelter": ["Stanton2c_EMShelter_TalarineDive"],
  "tamdon-plains-aid-shelter": ["Stanton2b_EMShelter_TamdonPlains"],
  "teddy-s-playhouse": ["Stanton3a_UGF_TeddysPlayhouse"],
  "terra-mills-hydrofarm": ["Stanton2a_TerraMillsHydro_HydroFarm"],
  "the-garden": ["Stanton2b__TheGarden"],
  "the-golden-riviera": ["Pyro3_Outpost_col_m_trdpst_otlw_006"],
  "the-necropolis": ["Stanton4_Stash_TheNecropolis"],
  "the-orphanage": ["Stanton3a_Stash_TheOrphanage"],
  "the-pit": ["Stanton3a_UGF_ThePit"],
  "the-yard": ["pyro3_outpost_col_s_frm_otlw_002"],
  "tram-and-myers-mining": ["Stanton2a_IndyMiner_TramMyers"],
  "utopia": ["Stanton2c_Utopia"],
  "watcher-s-depot": ["Pyro6_Outpost_col_xs_dpt_otlw_001"],
  "weeping-cove": ["Stanton1_WeepingCove"],
  "wheeler-s": ["Stanton3a_UGF_Wheelers"],
  "windfall": ["Pyro3_Outpost_col_s_scrp_otlw_002"],
  "wolf-point-aid-shelter": ["Stanton2b_EMShelter_WolfPoint"],
  "yang-s-place": ["Pyro2_Outpost_col_s_mng_indy_001"],
  "zephyr-windmill": ["Stanton1_Zephyr"]
};

// shared/places/data.ts
var L = (n) => n;
var STEM = { hurston: "Stanton_1_Hurston", crusader: "Stanton_2_Crusader", arccorp: "Stanton_3_ArcCorp", microtech: "Stanton_4_microTech" };
function lagranges(system, planet, planetName, code, raw, list2) {
  return list2.map(([n, name2, aliases]) => {
    const point = `${code}-L${n}`;
    return {
      id: point.toLowerCase(),
      name: name2 ?? point,
      kind: "lagrange",
      parent: system,
      system,
      designation: point,
      lagrange: L(n),
      blurb: name2 ? `Station at ${planetName}'s L${n} point.` : `${planetName}'s L${n} point.`,
      aliases: [point, `RR_${raw}_L${n}`, `${raw}_L${n}`, `${planet}_L${n}`, ...STEM[planet] ? [`${STEM[planet]}_L${n}`] : [], ...name2 ? [`${point} ${name2}`] : [], ...aliases ?? []]
    };
  });
}
var HAND_PLACES = [
  // ---- Stanton -------------------------------------------------------------------------------------------------
  { id: "stanton", name: "Stanton", kind: "system", system: "stanton", designation: "UEE system", blurb: "Four corporate-owned worlds. Where most citizens start.", aliases: ["StantonSolarSystem", "Stanton System"] },
  { id: "stanton-star", name: "Stanton", kind: "star", parent: "stanton", system: "stanton", designation: "Star", aliases: ["StantonStar"] },
  { id: "hurston", name: "Hurston", kind: "planet", parent: "stanton", system: "stanton", designation: "Stanton I", order: 1, blurb: "Hurston Dynamics. Mined-out, polluted, heavily industrial.", aliases: ["Stanton1", "Stanton_1_Hurston", "Stanton I"] },
  { id: "lorville", name: "Lorville", kind: "city", parent: "hurston", system: "stanton", blurb: "Landing zone and capital of Hurston.", aliases: ["Stanton1_Lorville", "Stanton_1_Hurston_Lorville", "ObjectContainer_Lorville_City"] },
  { id: "everus-harbor", name: "Everus Harbor", kind: "station", orbital: true, parent: "hurston", system: "stanton", blurb: "Station in orbit above Lorville.", aliases: ["RR_HUR_LEO", "Stanton_1_Hurston_EverusHarbor"] },
  { id: "arial", name: "Arial", kind: "moon", parent: "hurston", system: "stanton", designation: "Stanton I a", order: 1, aliases: ["Stanton1a", "Stanton_1a_Ariel", "Stanton_1a_Arial", "Ariel"] },
  { id: "aberdeen", name: "Aberdeen", kind: "moon", parent: "hurston", system: "stanton", designation: "Stanton I b", order: 2, aliases: ["Stanton1b", "Stanton_1b_Aberdeen", "Stanton_1_Hurston_Aberdeen"] },
  { id: "klescher", name: "Klescher Rehabilitation Facility", kind: "outpost", parent: "aberdeen", system: "stanton", blurb: "Prison.", aliases: ["Klescher", "klescher_rehabilitation_facility"] },
  { id: "magda", name: "Magda", kind: "moon", parent: "hurston", system: "stanton", designation: "Stanton I c", order: 3, aliases: ["Stanton1c", "Stanton_1c_Magda", "Stanton_1_Hurston_Magda"] },
  { id: "ita", name: "Ita", kind: "moon", parent: "hurston", system: "stanton", designation: "Stanton I d", order: 4, aliases: ["Stanton1d", "Stanton_1d_Ita", "Stanton_1_Hurston_Ita"] },
  ...lagranges("stanton", "hurston", "Hurston", "HUR", "HUR", [[1, "Green Glade Station"], [2, "Faithful Dream Station"], [3, "Thundering Express Station"], [4, "Melodic Fields Station"], [5, "High Course Station"]]),
  { id: "crusader", name: "Crusader", kind: "planet", parent: "stanton", system: "stanton", designation: "Stanton II", order: 2, blurb: "Gas giant. Crusader Industries builds ships on its floating platforms.", aliases: ["Stanton2", "Stanton_2_Crusader", "Stanton II"] },
  { id: "orison", name: "Orison", kind: "city", parent: "crusader", system: "stanton", blurb: "Landing zone on platforms in the clouds of Crusader.", aliases: ["Stanton2_Orison", "Stanton_2_Crusader_Orison", "orison_loc"] },
  { id: "seraphim-station", name: "Seraphim Station", kind: "station", orbital: true, parent: "crusader", system: "stanton", blurb: "Station in orbit above Orison.", aliases: ["RR_CRU_LEO", "rs_ext_cru-leo1", "Seraphim"] },
  { id: "cellin", name: "Cellin", kind: "moon", parent: "crusader", system: "stanton", designation: "Stanton II a", order: 1, aliases: ["Stanton2a", "Stanton_2a_Cellin", "Stanton_2_Crusader_Cellin"] },
  { id: "security-post-kareah", name: "Security Post Kareah", kind: "outpost", orbital: true, parent: "cellin", system: "stanton", aliases: ["Kareah", "Stanton_2a_Cellin_Kareah"] },
  { id: "daymar", name: "Daymar", kind: "moon", parent: "crusader", system: "stanton", designation: "Stanton II b", order: 2, aliases: ["Stanton2b", "Stanton_2b_Daymar", "Stanton_2_Crusader_Daymar"] },
  { id: "yela", name: "Yela", kind: "moon", parent: "crusader", system: "stanton", designation: "Stanton II c", order: 3, blurb: "Icy moon with its own asteroid ring.", aliases: ["Stanton2c", "Stanton_2c_Yela", "Stanton_2_Crusader_Yela"] },
  { id: "grimhex", name: "GrimHEX", kind: "station", orbital: true, parent: "yela", system: "stanton", blurb: "Outlaw station in the ring of Yela.", aliases: ["grimhex_oc", "Grim HEX"] },
  ...lagranges("stanton", "crusader", "Crusader", "CRU", "CRU", [[1, "Ambitious Dream Station"], [2, null], [3, null], [4, "Shallow Fields Station"], [5, "Beautiful Glen Station"]]),
  { id: "covalex-gundo", name: "Covalex Shipping Hub Gundo", kind: "station", orbital: true, parent: "daymar", system: "stanton", blurb: "Covalex shipping hub in orbit around Daymar.", aliases: ["Covalex Gundo", "Gundo", "OOC_CovalexShippingHub"] },
  { id: "aaron-halo", name: "Aaron Halo", kind: "belt", parent: "stanton", system: "stanton", designation: "Asteroid belt", order: 2.5, blurb: "Broad asteroid belt round Stanton. Crusader's orbit runs through it." },
  { id: "arccorp", name: "ArcCorp", kind: "planet", parent: "stanton", system: "stanton", designation: "Stanton III", order: 3, blurb: "A world almost entirely covered in city.", aliases: ["Stanton3", "Stanton_3_ArcCorp", "Stanton III"] },
  { id: "area18", name: "Area18", kind: "city", parent: "arccorp", system: "stanton", blurb: "Landing zone on ArcCorp.", aliases: ["Stanton3_Area18", "Stanton_3_ArcCorp_Area18", "area18_city_objectcontainer", "oc_a18_sp_int", "Area 18"] },
  { id: "baijini-point", name: "Baijini Point", kind: "station", orbital: true, parent: "arccorp", system: "stanton", blurb: "Station in orbit above Area18.", aliases: ["RR_ARC_LEO", "Stanton_3_ArcCorp_BaijiniPoint"] },
  { id: "lyria", name: "Lyria", kind: "moon", parent: "arccorp", system: "stanton", designation: "Stanton III a", order: 1, aliases: ["Stanton3a", "Stanton_3a_Lyria", "Stanton_3_ArcCorp_Lyria"] },
  { id: "wala", name: "Wala", kind: "moon", parent: "arccorp", system: "stanton", designation: "Stanton III b", order: 2, aliases: ["Stanton3b", "Stanton_3b_Wala", "Stanton_3_ArcCorp_Wala"] },
  ...lagranges("stanton", "arccorp", "ArcCorp", "ARC", "ARC", [[1, "Wide Forest Station"], [2, "Lively Pathway Station"], [3, "Modern Express Station"], [4, "Faint Glen Station"], [5, "Yellow Core Station"]]),
  { id: "microtech", name: "microTech", kind: "planet", parent: "stanton", system: "stanton", designation: "Stanton IV", order: 4, blurb: "Cold, cloud-covered home of the mobiGlas.", aliases: ["Stanton4", "Stanton_4_microTech", "Stanton IV"] },
  { id: "new-babbage", name: "New Babbage", kind: "city", parent: "microtech", system: "stanton", blurb: "Landing zone and capital of microTech.", aliases: ["Stanton4_NewBabbage", "Stanton_4_Microtech_NewBabbage", "newbabbage_loc"] },
  { id: "port-tressler", name: "Port Tressler", kind: "station", orbital: true, parent: "microtech", system: "stanton", blurb: "Station in orbit above New Babbage.", aliases: ["RR_MIC_LEO", "Stanton_4_Microtech_PortTressler"] },
  { id: "calliope", name: "Calliope", kind: "moon", parent: "microtech", system: "stanton", designation: "Stanton IV a", order: 1, aliases: ["Stanton4a", "Stanton_4a_Calliope", "Stanton_4_Microtech_Calliope"] },
  { id: "clio", name: "Clio", kind: "moon", parent: "microtech", system: "stanton", designation: "Stanton IV b", order: 2, aliases: ["Stanton4b", "Stanton_4b_Clio"] },
  { id: "euterpe", name: "Euterpe", kind: "moon", parent: "microtech", system: "stanton", designation: "Stanton IV c", order: 3, aliases: ["Stanton4c", "Stanton_4c_Euterpe"] },
  ...lagranges("stanton", "microtech", "microTech", "MIC", "MIC", [[1, "Shallow Frontier Station"], [2, "Long Forest Station"], [3, "Endless Odyssey Station"], [4, "Red Crossroads Station"], [5, "Modern Icarus Station"]]),
  { id: "stanton-pyro-gateway", name: "Pyro Gateway", kind: "gateway", parent: "stanton", system: "stanton", leadsTo: "pyro", designation: "Jump point", blurb: "Station at the jump point from Stanton to Pyro.", aliases: ["RR_JP_StantonPyro", "Stanton-Pyro Jump Point", "Pyro Gateway (Stanton)"] },
  { id: "stanton-nyx-gateway", name: "Nyx Gateway", kind: "gateway", parent: "stanton", system: "stanton", leadsTo: "nyx", designation: "Jump point", blurb: "Station at the jump point from Stanton to Nyx, far out and about 20 Gm above the plane of the planets. It used to be the Magnus Gateway.", aliases: ["RR_JP_StantonNyx", "RR_JP_StantonMagnus", "Stanton-Magnus Jump Point", "Stanton-Nyx Jump Point", "Magnus Gateway", "Nyx Gateway (Stanton)"] },
  { id: "stanton-terra-gateway", name: "Terra Gateway", kind: "gateway", parent: "stanton", system: "stanton", designation: "Jump point", blurb: "Station at the Terra jump point. Terra itself is not in the game yet.", aliases: ["RR_JP_StantonTerra", "Stanton-Terra Jump Point", "Terra Gateway (Stanton)"] },
  ...[["Dasi", "Hurston", 1], ["Selo", "Crusader", 2], ["Kinga", "microTech", 4]].map(([n, near, planet]) => ({ id: `wikelo-${String(n).toLowerCase()}`, name: `Wikelo Emporium ${n} Station`, kind: "station", parent: "stanton", minor: true, system: "stanton", designation: "Wikelo Emporium", blurb: `Wikelo's trading post in open space, about 2 Gm from ${near}.`, aliases: [`Wikelo ${n}`, `Wikelo Emporium ${n}`, `TheCollectorAsteroid_Stanton${planet}`] })),
  // ---- Pyro ----------------------------------------------------------------------------------------------------
  { id: "pyro", name: "Pyro", kind: "system", system: "pyro", designation: "Unclaimed system", blurb: "Lawless system around an unstable flare star.", aliases: ["PyroSolarSystem", "Pyro System"] },
  { id: "pyro-star", name: "Pyro", kind: "star", parent: "pyro", system: "pyro", designation: "Flare star", aliases: ["PyroStar"] },
  { id: "pyro-i", name: "Pyro I", kind: "planet", parent: "pyro", system: "pyro", designation: "Pyro I", order: 1, aliases: ["Pyro1"] },
  { id: "monox", name: "Monox", kind: "planet", parent: "pyro", system: "pyro", designation: "Pyro II", order: 2, aliases: ["Pyro2", "Pyro II", "Pyro_2_Monox"] },
  { id: "bloom", name: "Bloom", kind: "planet", parent: "pyro", system: "pyro", designation: "Pyro III", order: 3, aliases: ["Pyro3", "Pyro III", "Pyro_3_Bloom"] },
  { id: "orbituary", name: "Orbituary", kind: "station", orbital: true, parent: "bloom", system: "pyro", blurb: "Station in orbit around Bloom.", aliases: ["RR_P3_LEO", "pyro3_orbituary"] },
  { id: "pyro-v", name: "Pyro V", kind: "planet", parent: "pyro", system: "pyro", designation: "Pyro V", order: 5, blurb: "Green gas giant with six moons, plus the captured Pyro IV.", aliases: ["Pyro5"] },
  { id: "ignis", name: "Ignis", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V a", order: 1, aliases: ["Pyro5a", "Pyro_5a_Ignis"] },
  { id: "vatra", name: "Vatra", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V b", order: 2, aliases: ["Pyro5b", "Pyro_5b_Vatra"] },
  { id: "adir", name: "Adir", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V c", order: 3, aliases: ["Pyro5c", "Pyro_5c_Adir"] },
  { id: "fairo", name: "Fairo", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V d", order: 4, aliases: ["Pyro5d", "Pyro_5d_Fairo"] },
  { id: "fuego", name: "Fuego", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V e", order: 5, aliases: ["Pyro5e", "Pyro_5e_Fuego"] },
  { id: "vuur", name: "Vuur", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Pyro V f", order: 6, aliases: ["Pyro5f", "Pyro_5f_Vuur"] },
  { id: "pyro-iv", name: "Pyro IV", kind: "moon", parent: "pyro-v", system: "pyro", designation: "Captured planet", order: 7, blurb: "Once a planet of its own, knocked into orbit around Pyro V.", aliases: ["Pyro4"] },
  { id: "terminus", name: "Terminus", kind: "planet", parent: "pyro", system: "pyro", designation: "Pyro VI", order: 6, aliases: ["Pyro6", "Pyro VI", "Pyro_6_Terminus"] },
  { id: "ruin-station", name: "Ruin Station", kind: "station", orbital: true, parent: "terminus", system: "pyro", blurb: "Station in orbit around Terminus. XenoThreat territory.", aliases: ["RR_P6_LEO", "rs_ext_pyro6_leo"] },
  ...lagranges("pyro", "pyro1", "Pyro I", "PYR1", "P1", [[1, null], [2, "PYAM-FARSTAT-1-2"], [3, "PYAM-FARSTAT-1-3"], [4, null], [5, "PYAM-FARSTAT-1-5"]]),
  ...lagranges("pyro", "pyro2", "Monox", "PYR2", "P2", [[1, null], [2, null], [3, "PYAM-FARSTAT-2-3"], [4, "Checkmate Station", ["Checkmate", "pyro2_checkmate", "p2l4_contestedzone"]], [5, null]]),
  ...lagranges("pyro", "pyro3", "Bloom", "PYR3", "P3", [[1, "Starlight Service Station", ["Starlight", "pyro3_starlight"]], [2, null], [3, "Patch City", ["pyro3_patchcity"]], [4, "PYAM-SUPVISR-3-4"], [5, "PYAM-FARSTAT-3-5", ["PYAM-SUPVISR-3-5"]]]),
  ...lagranges("pyro", "pyro5", "Pyro V", "PYR5", "P5", [[1, "PYAM-FARSTAT-5-1"], [2, "Gaslight", ["p5l2_contestedzone"]], [3, "PYAM-FARSTAT-5-3"], [4, "Rod's Fuel 'N Supplies"], [5, "Rat's Nest"]]),
  ...lagranges("pyro", "pyro6", "Terminus", "PYR6", "P6", [[1, null], [2, "PYAM-FARSTAT-6-2"], [3, "Endgame"], [4, "Dudley & Daughters"], [5, "Megumi Refueling"]]),
  { id: "pyam-exhang-0-1", name: "PYAM-EXHANG-0-1", kind: "station", parent: "pyro", system: "pyro", designation: "Asteroid station", blurb: "Station in an asteroid close to the star, above the plane of the planets." },
  { id: "pyro-stanton-gateway", name: "Stanton Gateway", kind: "gateway", parent: "pyro", system: "pyro", leadsTo: "stanton", designation: "Jump point", blurb: "Station at the jump point from Pyro to Stanton.", aliases: ["RR_JP_PyroStanton", "Pyro-Stanton Jump Point", "Stanton Gateway (Pyro)"] },
  { id: "pyro-nyx-gateway", name: "Nyx Gateway", kind: "gateway", parent: "pyro", system: "pyro", leadsTo: "nyx", designation: "Jump point", blurb: "Station at the jump point from Pyro to Nyx.", aliases: ["RR_JP_PyroNyx", "Pyro-Nyx Jump Point", "Nyx Gateway (Pyro)"] },
  // ---- Nyx -----------------------------------------------------------------------------------------------------
  { id: "nyx", name: "Nyx", kind: "system", system: "nyx", designation: "Unclaimed system", blurb: "Frontier system on the edge of a dark nebula. Home of Levski and the People's Alliance.", aliases: ["NyxSolarSystem", "Nyx System"] },
  { id: "nyx-star", name: "Nyx", kind: "star", parent: "nyx", system: "nyx", designation: "Star", aliases: ["NyxStar"] },
  { id: "nyx-i", name: "Nyx I", kind: "planet", parent: "nyx", system: "nyx", designation: "Nyx I", order: 1, aliases: ["Nyx1"] },
  { id: "nyx-ii", name: "Nyx II", kind: "planet", parent: "nyx", system: "nyx", designation: "Nyx II", order: 2, aliases: ["Nyx2"] },
  { id: "glaciem-ring", name: "Glaciem Ring", kind: "belt", parent: "nyx", system: "nyx", designation: "Nyx belt alpha", order: 2.5, blurb: "Dense asteroid belt. Delamar and Levski are inside it." },
  { id: "delamar", name: "Delamar", kind: "asteroid", parent: "nyx", system: "nyx", designation: "Asteroid in the Glaciem Ring", order: 2.5 },
  { id: "levski", name: "Levski", kind: "city", parent: "delamar", system: "nyx", blurb: "Landing zone inside Delamar, run by the People's Alliance.", aliases: ["Nyx_Levski", "Delamar_Levski"] },
  { id: "nyx-iii", name: "Nyx III", kind: "planet", parent: "nyx", system: "nyx", designation: "Nyx III", order: 3, blurb: "Ice giant.", aliases: ["Nyx3"] },
  { id: "keeger-belt", name: "Keeger Belt", kind: "belt", parent: "nyx", system: "nyx", designation: "Nyx belt beta", order: 4, blurb: "Asteroid belt at the system's edge." },
  ...["Alpha", "Delta", "Lambda", "Theta"].map((g) => ({ id: `peoples-service-station-${g.toLowerCase()}`, name: `People's Service Station ${g}`, kind: "station", parent: "nyx", system: "nyx", designation: "In the Keeger Belt", blurb: "Rearm, refuel and restock station run by the People's Alliance, in the Keeger Belt.", aliases: [`PSS ${g}`] })),
  ...["Alpha", "Bravo", "Charlie"].map((g) => ({ id: `transit-point-glaciem-${g.toLowerCase()}`, name: `Transit Point Glaciem ${g}`, kind: "station", parent: "nyx", system: "nyx", designation: "In the Glaciem Ring", blurb: "Way station in the Glaciem Ring.", aliases: [`glaciemring_TransitPoint_${g}`] })),
  ...["127", "204", "235", "267", "304", "320", "425", "521", "546", "608"].map((n) => ({ id: `brk-${n}`, name: `QV Breaker Station BRK-${n}`, kind: "station", parent: "nyx", system: "nyx", designation: "In the Keeger Belt", blurb: "Abandoned QV station in the Keeger Belt, built to crack open asteroids for their minerals.", minor: true, aliases: [`BRK-${n}`] })),
  // Named places on Nyx I from the game's own site names; where on the planet they are is not known.
  ...["Eastern Expanse", "Fenwick Territories", "Last Junction", "Lucky Wells", "Planters Claim", "Port Hamlet", "Rising Park", "Rocky Hold", "Vera Rest"].map((name2) => ({ id: name2.toLowerCase().replace(/ /g, "-"), name: name2, kind: "outpost", parent: "nyx-i", system: "nyx", unplaced: true })),
  { id: "nyx-stanton-gateway", name: "Stanton Gateway", kind: "gateway", parent: "nyx", system: "nyx", leadsTo: "stanton", designation: "Jump point", blurb: "Station at the jump point from Nyx to Stanton.", aliases: ["RR_JP_NyxStanton", "RR_JP_NyxCastra", "Nyx-Stanton Jump Point", "Stanton Gateway (Nyx)"] },
  { id: "nyx-pyro-gateway", name: "Pyro Gateway", kind: "gateway", parent: "nyx", system: "nyx", leadsTo: "pyro", designation: "Jump point", blurb: "Station at the jump point from Nyx to Pyro.", aliases: ["RR_JP_NyxPyro", "Nyx-Pyro Jump Point", "Pyro Gateway (Nyx)"] }
];
var PLACES = [...HAND_PLACES, ...EXTRA_PLACES].map((p) => {
  const z = [...ZONE_ALIASES[p.id] ?? [], ...GAME_NAMES[p.id] ?? []];
  return z.length ? { ...p, aliases: [.../* @__PURE__ */ new Set([...p.aliases ?? [], ...z])] } : p;
});

// shared/places/resolve.ts
var key = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^ooc[_\s]/, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "");
var byId = new Map(PLACES.map((p) => [p.id, p]));
var childrenOf = /* @__PURE__ */ new Map();
var index = /* @__PURE__ */ new Map();
function add(k, p) {
  if (!k) return;
  const had = index.get(k);
  if (had === void 0) index.set(k, p);
  else if (had !== p) index.set(k, null);
}
for (const p of PLACES) if (p.parent) childrenOf.set(p.parent, [...childrenOf.get(p.parent) ?? [], p]);
for (const p of PLACES) for (const a of [p.id, ...p.kind === "star" ? [] : [p.name], ...p.aliases ?? []]) add(key(a), p);
var exact = (s) => index.get(key(s)) ?? null;
function resolvePlace(raw) {
  if (typeof raw !== "string") return null;
  let s = raw.trim().slice(0, 200);
  if (!s || /^\d+$/.test(s)) return null;
  const parts = s.split(">").map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const hit = resolvePlace(parts[i]);
      if (hit) return i === parts.length - 1 ? hit : { place: hit.place, match: "area" };
    }
    return null;
  }
  s = s.replace(/_\d{4,}_\d+$/, "");
  let p = exact(s);
  if (p) return { place: p, match: "exact" };
  const noParen = s.replace(/\s*\([^)]*\)\s*$/, "");
  if (noParen !== s && (p = exact(noParen))) return { place: p, match: "exact" };
  if (/^asteroidcluster(base)?[_ ]nyx[_ ]/i.test(s) && (p = exact(/keeger/i.test(s) ? "keeger-belt" : "nyx"))) return { place: p, match: "area" };
  const stop = /^rs_(?:int|ext|entry|comm)_(hur|cru|arc|mic|p\d)-?leo\d*(?:_ruinstation)?$/i.exec(s);
  if (stop && (p = exact(`RR ${stop[1].toUpperCase()} LEO`))) return { place: p, match: "exact" };
  const hangar = /^hangar_[a-z]+_(newbabbage|lorville|area18|orison|levski)_\d+$/i.exec(s);
  if (hangar && (p = exact(hangar[1]))) return { place: p, match: "exact" };
  const body = /(?:^|[^a-z])(stanton|pyro|nyx)_?([1-6])_?([a-f])?(?![a-z0-9])/i.exec(s);
  if (body && (p = exact(`${body[1]}${body[2]}${body[3] ?? ""}`))) return { place: p, match: "area" };
  return null;
}

// shared/location/data.ts
var BODIES = [
  ["daymar", "Daymar", "stanton", -18930539540, -2610158765, 0, 295e3, 59e4, 2.48000002, 27.48225, 281.5734, 8.54],
  ["microtech", "microTech", "stanton", 22462085252, 37185744964, 0, 1e6, 23e5, 4.11999999, 131.62093, 148.1165, 3.96],
  ["lyria", "Lyria", "stanton", 18703607170, -22121650134, 0, 223e3, 446e3, 6.42999983, 85.38341, 38.4123, 5.59],
  ["wala", "Wala", "stanton", 18379649310, -22000466768, 0, 283e3, 566300, 6.32000017, 294.84139, 38.0666, 5.64],
  ["arial", "Arial", "stanton", 12892673308, -31476128, 0, 344500, 689e3, 5.51000023, 293.73835, 84.0661, 12.84],
  ["crusader", "Crusader", "stanton", -18962176e3, -266496e4, 0, 745e4, 15e6, 5.0999999, 152.31134, 281.7125, 8.52],
  ["ita", "Ita", "stanton", 12830194716, 114913608, 0, 325e3, 65e4, 4.8499999, 143.81845, 84.6914, 12.91],
  ["calliope", "Calliope", "stanton", 22398369308, 37168840679, 0, 24e4, 480666, 4.59000015, 114.33502, 148.1778, 3.96],
  ["cellin", "Cellin", "stanton", -18987611119, -2709009661, 0, 26e4, 520666, 4.44999981, 300.53055, 281.8238, 8.51],
  ["euterpe", "Euterpe", "stanton", 22488109736, 37081123565, 0, 213e3, 425666, 4.28000021, 72.55387, 148.0115, 3.96],
  ["clio", "Clio", "stanton", 22476728221, 37091020074, 0, 337170, 674334, 3.25, 285.4201, 148.0317, 3.96],
  ["hurston", "Hurston", "stanton", 12850457093, 0, 0, 1e6, 2e6, 2.48000002, 27.48148, 84.1869, 12.88],
  ["arccorp", "ArcCorp", "stanton", 18587664740, -22151916920, 0, 8e5, 19e5, 3.1099999, 88.71797, 38.2018, 5.6],
  ["aberdeen", "Aberdeen", "stanton", 12905757636, 40955550, 0, 274e3, 548e3, 2.5999999, 198.9812, 84.3938, 12.83],
  ["magda", "Magda", "stanton", 12792686359, -74464581, 0, 340830, 681666, 1.94000006, 117.21682, 83.8271, 12.93],
  ["yela", "Yela", "stanton", -19022916799, -2613996152, 0, 313e3, 1016e3, 1.8200005, 272.20521, 281.5301, 8.5],
  ["terminus", "Terminus", "pyro", -48118273944, 48503131771, 0, 285e3, 87e4, 2.8699999, 36.30462, 224.7718, 0],
  ["vuur", "Vuur", "pyro", -4049992263, -42648947302, 0, 452830, 905666, 5.1599998, 22.7668, 354.5754, 0],
  ["fuego", "Fuego", "pyro", -3780112370, -42827196065, 0, 465670, 931334, 0, 165.3318, 354.9559, 0],
  ["fairo", "Fairo", "pyro", -3946435047, -42879838720, 0, 392240, 784480, 5.0799999, 264.57656, 354.7416, 0],
  ["adir", "Adir", "pyro", -3815641311, -42729093564, 0, 431e3, 862e3, 2.3699999, 191.86974, 354.8971, 0],
  ["vatra", "Vatra", "pyro", -3889837194, -42688068412, 0, 365810, 731610, 3.4200001, 230.6521, 354.7935, 0],
  ["ignis", "Ignis", "pyro", -3965335405, -42774798745, 0, 393170, 786334, 3.4400001, 250.61587, 354.7037, 0],
  ["pyro-v", "Pyro V", "pyro", -3912426734, -42758732598, 0, 7812300, 11161074, 5.0999999, 170.16524, 354.772, 0],
  ["pyro-iv", "Pyro IV", "pyro", -3704137544, -43071659311, 0, 321400, 942800, 4.0900002, 113.36183, 355.0847, 0],
  ["bloom", "Bloom", "pyro", -16103894580, 7587938799, 0, 413900, 1127800, 5.0300002, 109.58337, 244.7708, 0],
  ["monox", "Monox", "pyro", 6057267168, -8724931117, 0, 529500, 1359e3, 3.1099999, 88.71904, 34.7702, 0],
  ["pyro-i", "Pyro I", "pyro", -7920920853, -2386976476, 0, 411700, 1123400, 2.4200001, 256.83225, 286.7702, 0],
  ["delamar", "Delamar", "nyx", -9641675715, -11490740301, -113972, 65e3, 7e5, 0, 270, 320.0006, 0],
  ["nyx-i", "Nyx I", "nyx", 6469339220, -3794425469, 0, 1e6, 2e6, 2.48, 27.37875, 59.6073, 0],
  ["nyx-ii", "Nyx II", "nyx", -3591210931, 9866771447, 0, 3e5, 5e5, 0, 270, 200, 0],
  ["nyx-iii", "Nyx III", "nyx", -29109694336, -24425930756, 0, 3e5, 5e5, 0, 270, 310, 0]
];
var SURFACE_PLACES = [
  ["lorville", "Lorville", "hurston", 34.86, -113.62, 0, 856],
  ["everus-harbor", "Everus Harbor", "hurston", 25.6, -119.34, 1149e3],
  ["klescher", "Klescher Rehabilitation Facility", "aberdeen", -34.65, 78.41, 0, 1020],
  ["orison", "Orison", "crusader", 44.55, -9.26, 0, 79252],
  ["seraphim-station", "Seraphim Station", "crusader", 42.68, -13.26, 8211e3],
  ["security-post-kareah", "Security Post Kareah", "cellin", 25.46, -88.41, 465e3],
  ["grimhex", "GrimHEX", "yela", -0.17, 146, 686e3],
  ["covalex-gundo", "Covalex Shipping Hub Gundo", "daymar", -30.96, 118.84, 583e3],
  ["area18", "Area18", "arccorp", -19.11, -171.12, 0, 588],
  ["baijini-point", "Baijini Point", "arccorp", -23.27, -157.4, 91e4],
  ["new-babbage", "New Babbage", "microtech", 48.04, 38.85, 0, 21],
  ["port-tressler", "Port Tressler", "microtech", 45.93, 44.19, 1126e3],
  ["orbituary", "Orbituary", "bloom", 15.54, -62.14, 844e3],
  ["ruin-station", "Ruin Station", "terminus", -12.95, 136.2, 448e3],
  ["baltz-s-main-site", "Baltz's Main Site", "nyx-i", 37.51, 5.91, 0, 447],
  ["barraclough-s-main-site", "Barraclough's Main Site", "nyx-i", 44.35, 41.88, 0, 4332],
  ["burchard-s-main-site", "Burchard's Main Site", "nyx-i", -1.48, -124.45, 0, 2187],
  ["covalex-center-r1yw67", "Covalex Center R1YW67", "nyx-i", 46.7, 55.13, 0, 3970],
  ["covalex-center-r9cc55", "Covalex Center R9CC55", "nyx-i", 41.45, -10.9, 0, 45],
  ["covalex-center-w9ig05", "Covalex Center W9IG05", "nyx-i", -49.36, -152.69, 0, 2586],
  ["covalex-complex-c7jn35", "Covalex Complex C7JN35", "nyx-i", -48.98, -112.53, 0, 5203],
  ["covalex-complex-l2eo13", "Covalex Complex L2EO13", "nyx-i", -45.76, 93.42, 0, 68],
  ["covalex-complex-u3qn17", "Covalex Complex U3QN17", "nyx-i", -6.41, -133.31, 0, 2334],
  ["covalex-hub-g7dd04", "Covalex Hub G7DD04", "nyx-i", -42.97, -160.93, 0, 2975],
  ["covalex-main-site-i2ee57", "Covalex Main Site I2EE57", "nyx-i", -45.24, -121.76, 0, 5575],
  ["covalex-square-s9ga40", "Covalex Square S9GA40", "nyx-i", -50.36, -116.08, 0, 4666],
  ["decker-s-central", "Decker's Central", "nyx-i", -40.9, 100.29, 0, 15],
  ["dohm-s-complex", "Dohm's Complex", "nyx-i", 1.43, -134.36, 0, 2019],
  ["martucci-s-main-site", "Martucci's Main Site", "nyx-i", 47.44, -101.55, 0, 8],
  ["ortega-s-square", "Ortega's Square", "nyx-i", 53.95, -111.04, 0, 43],
  ["rayari-embleton-hub", "Rayari Embleton Hub", "nyx-i", 32.39, -3.76, 0, 342],
  ["rayari-fakier-complex", "Rayari Fakier Complex", "nyx-i", -41.5, -149.03, 0, 3716],
  ["shubin-center-ftk-723", "Shubin Center FTK-723", "nyx-i", -53.5, 77.47, 0, 2],
  ["shubin-center-uqe-366", "Shubin Center UQE-366", "nyx-i", 33.88, 161.25, 0, 3357],
  ["shubin-hub-ebn-082", "Shubin Hub EBN-082", "nyx-i", 25.99, 167.64, 0, 5071],
  ["shubin-hub-mgb-229", "Shubin Hub MGB-229", "nyx-i", -36.28, -167.92, 0, 2578],
  ["shubin-operations-sio-397", "Shubin Operations SIO-397", "nyx-i", 20.15, 165.44, 0, 4320],
  ["souza-s-square", "Souza's Square", "nyx-i", -47.88, 84.39, 0, 300],
  ["spooner-s-operations", "Spooner's Operations", "nyx-i", -8.34, -131.6, 0, 2423],
  ["derelict-outpost-adir", "Derelict Outpost", "adir", 25.14, -111.51, 0, -1951],
  ["prophet-s-peak", "Prophet's Peak", "adir", 20.97, -125.46, 0, 1333],
  ["bueno-ravine", "Bueno Ravine", "bloom", -7.97, -65.36, 0, 902],
  ["carver-s-ridge", "Carver's Ridge", "bloom", -6.66, -61.54, 0, 588],
  ["colonial-bunker-001-bloom", "Colonial Bunker #001", "bloom", -29.25, 85.14, 0, 2],
  ["colonial-bunker-002-bloom", "Colonial Bunker #002", "bloom", -29.28, 85.86, 0, 25],
  ["colonial-bunker-003-bloom", "Colonial Bunker #003", "bloom", -28.64, 85.23, 0, 156],
  ["colonial-bunker-004-bloom", "Colonial Bunker #004", "bloom", -29.33, 84.75, 0, 7],
  ["colonial-bunker-005-bloom", "Colonial Bunker #005", "bloom", -7.39, 102.99, 0, 47],
  ["colonial-bunker-006-bloom", "Colonial Bunker #006", "bloom", -7.44, 103.35, 0, 46],
  ["colonial-bunker-007", "Colonial Bunker #007", "bloom", -7.91, 103.13, 0, 28],
  ["colonial-bunker-008", "Colonial Bunker #008", "bloom", -8.38, 102.59, 0, 136],
  ["colonial-bunker-009", "Colonial Bunker #009", "bloom", -7.72, 102.75, 0, 772],
  ["colonial-bunker-010", "Colonial Bunker #010", "bloom", -8.37, 103.21, 0, 40],
  ["colonial-outpost-001-bloom", "Colonial Outpost #001", "bloom", -29.53, 85.3, 0, 9],
  ["colonial-outpost-002-bloom", "Colonial Outpost #002", "bloom", -29.39, 85.78, 0, 23],
  ["colonial-outpost-003-bloom", "Colonial Outpost #003", "bloom", -29.37, 85.97, 0, 10],
  ["colonial-outpost-004-bloom", "Colonial Outpost #004", "bloom", -28.65, 85.39, 0, 62],
  ["colonial-outpost-005-bloom", "Colonial Outpost #005", "bloom", -28.6, 85.45, 0, 27],
  ["colonial-outpost-006-bloom", "Colonial Outpost #006", "bloom", -29.45, 84.62, 0, 5],
  ["colonial-outpost-007-bloom", "Colonial Outpost #007", "bloom", -29.47, 84.72, 0, 4],
  ["colonial-outpost-008-bloom", "Colonial Outpost #008", "bloom", -7.74, 102.65, 0, 790],
  ["colonial-outpost-009-bloom", "Colonial Outpost #009", "bloom", -7.72, 102.6, 0, 779],
  ["colonial-outpost-010", "Colonial Outpost #010", "bloom", -7.43, 103.08, 0, 16],
  ["colonial-outpost-011", "Colonial Outpost #011", "bloom", -7.53, 103.26, 0, 20],
  ["colonial-outpost-012", "Colonial Outpost #012", "bloom", -7.88, 103.23, 0, 18],
  ["colonial-outpost-013", "Colonial Outpost #013", "bloom", -8.24, 102.58, 0, 23],
  ["colonial-outpost-014", "Colonial Outpost #014", "bloom", -8.26, 102.51, 0, 14],
  ["colonial-outpost-015-occupied", "Colonial Outpost #015, Occupied", "bloom", 15.94, 160.78, 0, 3],
  ["colonial-outpost-016", "Colonial Outpost #016", "bloom", -5.35, 3.15, 0, 116],
  ["derelict-outpost-026-occupied", "Derelict Outpost #026 (occupied)", "bloom", -4.32, -60.18, 0, 319],
  ["derelict-outpost-027-occupied", "Derelict Outpost #027 (occupied)", "bloom", 18.13, 33.48, 0, 63],
  ["frigid-knot", "Frigid Knot", "bloom", -55.93, 5.9, 0, 58],
  ["narena-s-rest", "Narena's Rest", "bloom", -1.63, 162.73, 0, 418],
  ["prospect-depot", "Prospect Depot", "bloom", -6.28, -66.71, 0, 368],
  ["shadowfall", "Shadowfall", "bloom", -7.92, 102.92, 0, 15],
  ["shepherd-s-rest", "Shepherd's Rest", "bloom", -29.23, 85.33, 0, 9],
  ["the-golden-riviera", "The Golden Riviera", "bloom", 0.8, 158.26, 0, 56],
  ["the-yard", "The Yard", "bloom", 18.61, 28.77, 0, 21],
  ["windfall", "Windfall", "bloom", -1.69, -71.75, 0, 699],
  ["derelict-outpost-01", "Derelict Outpost #01", "fairo", 10.88, -135.7, 0, 33],
  ["feo-canyon-depot", "Feo Canyon Depot", "fairo", 12.01, -148.92, 0, 4],
  ["derelict-outpost-fuego", "Derelict Outpost", "fuego", -53.73, 175.77, 0, 1289],
  ["ashland", "Ashland", "ignis", 42.14, -175, 0, 2748],
  ["derelict-outpost-ignis", "Derelict Outpost", "ignis", 35.34, -169.95, 0, 2762],
  ["kabir-s-post", "Kabir's Post", "ignis", 15.93, 114.12, 0, 3282],
  ["arid-reach", "Arid Reach", "monox", -10.09, 90.69, 0, 5],
  ["colonial-bunker-001-monox", "Colonial Bunker #001", "monox", -31.04, -32.63, 0, 970],
  ["colonial-bunker-002-monox", "Colonial Bunker #002", "monox", -30.81, -32.65, 0, 1017],
  ["colonial-bunker-005-monox", "Colonial Bunker #005", "monox", -30.5, -32.38, 0, 1018],
  ["colonial-bunker-006-monox", "Colonial Bunker #006", "monox", -30.96, -33.09, 0, 995],
  ["colonial-bunker-011", "Colonial Bunker #011", "monox", -30.16, -34.73, 0, 810],
  ["colonial-bunker-016", "Colonial Bunker #016", "monox", 73.9, -165.91, 0, 207],
  ["colonial-bunker-019", "Colonial Bunker #019", "monox", 74.34, -166.63, 0, 239],
  ["colonial-outpost-xs-001", "Colonial Outpost XS #001", "monox", -30.43, -32.46, 0, 1e3],
  ["colonial-outpost-xs-002", "Colonial Outpost XS #002", "monox", -30.48, -32.48, 0, 1009],
  ["colonial-outpost-xs-003", "Colonial Outpost XS #003", "monox", -30.62, -32.82, 0, 1005],
  ["colonial-outpost-xs-004", "Colonial Outpost XS #004", "monox", -31.16, -32.27, 0, 903],
  ["colonial-outpost-xs-008", "Colonial Outpost XS #008", "monox", -30.98, -33.12, 0, 1006],
  ["colonial-outpost-xs-017", "Colonial Outpost XS #017", "monox", -25.46, -15.65, 0, 945],
  ["colonial-outpost-xs-021", "Colonial Outpost XS #021", "monox", -25.85, -14.75, 0, 910],
  ["colonial-outpost-xs-023", "Colonial Outpost XS #023", "monox", -25.46, -15.21, 0, 832],
  ["colonial-outpost-xs-026", "Colonial Outpost XS #026", "monox", 73.49, -165.96, 0, 178],
  ["jackson-s-swap", "Jackson's Swap", "monox", -30.9, -32.69, 0, 1017],
  ["last-ditch", "Last Ditch", "monox", 73.84, -166.29, 0, 304],
  ["ostler-s-claim", "Ostler's Claim", "monox", -14.88, -6.1, 0, 612],
  ["remote-outpost-monox", "Remote Outpost", "monox", -30.75, -34.74, 0, 793],
  ["remote-outpost-monox-1228", "Remote Outpost", "monox", -25.48, -15.57, 0, 793],
  ["remote-outpost-monox-1229", "Remote Outpost", "monox", 73.83, -164.76, 0, 793],
  ["remote-outpost-monox-1231", "Remote Outpost", "monox", 74, -166.03, 0, 793],
  ["remote-outpost-monox-1235", "Remote Outpost", "monox", -30.77, -35.11, 0, 793],
  ["remote-outpost-monox-1236", "Remote Outpost", "monox", -30.21, -34.74, 0, 793],
  ["remote-outpost-monox-1238", "Remote Outpost", "monox", -31.39, -32.8, 0, 793],
  ["remote-outpost-monox-1239", "Remote Outpost", "monox", -31.39, -32.87, 0, 793],
  ["remote-outpost-monox-1240", "Remote Outpost", "monox", 74.31, -166.28, 0, 793],
  ["remote-outpost-monox-1241", "Remote Outpost", "monox", 73.42, -165.94, 0, 793],
  ["remote-outpost-monox-1242", "Remote Outpost", "monox", -26.06, -15.22, 0, 793],
  ["remote-outpost-monox-1244", "Remote Outpost", "monox", 74.06, -167.98, 0, 793],
  ["remote-outpost-monox-1245", "Remote Outpost", "monox", -31.18, -32.32, 0, 793],
  ["remote-outpost-monox-1246", "Remote Outpost", "monox", -30.22, -34.8, 0, 793],
  ["remote-outpost-monox-1247", "Remote Outpost", "monox", -30.82, -34.78, 0, 793],
  ["remote-outpost-monox-1248", "Remote Outpost", "monox", 73.85, -166.6, 0, 793],
  ["remote-outpost-monox-1249", "Remote Outpost", "monox", -30.63, -32.76, 0, 793],
  ["remote-outpost-monox-1250", "Remote Outpost", "monox", -30.96, -35.35, 0, 793],
  ["remote-outpost-monox-1253", "Remote Outpost", "monox", -30.48, -35.45, 0, 793],
  ["remote-outpost-monox-1254", "Remote Outpost", "monox", -30.97, -35.3, 0, 793],
  ["remote-outpost-monox-1255", "Remote Outpost", "monox", -25.48, -15.25, 0, 793],
  ["remote-outpost-monox-1256", "Remote Outpost", "monox", -25.59, -15.13, 0, 793],
  ["remote-outpost-monox-1257", "Remote Outpost", "monox", -31.1, -32.35, 0, 793],
  ["remote-outpost-monox-1259", "Remote Outpost", "monox", -30.73, -35.11, 0, 793],
  ["remote-outpost-monox-1261", "Remote Outpost", "monox", -30.79, -34.69, 0, 793],
  ["remote-outpost-monox-1263", "Remote Outpost", "monox", -25.71, -15.01, 0, 793],
  ["remote-outpost-monox-1264", "Remote Outpost", "monox", -25.37, -15.52, 0, 793],
  ["remote-outpost-monox-1265", "Remote Outpost", "monox", -25.32, -15.45, 0, 793],
  ["remote-outpost-monox-1267", "Remote Outpost", "monox", -25.79, -14.8, 0, 793],
  ["remote-outpost-monox-1268", "Remote Outpost", "monox", -30.41, -34.96, 0, 793],
  ["remote-outpost-monox-1271", "Remote Outpost", "monox", -26.18, -15.18, 0, 793],
  ["slowburn-depot", "Slowburn Depot", "monox", 74.2, -164.57, 0, 315],
  ["sunset-mesa", "Sunset Mesa", "monox", -30.55, -35.12, 0, 812],
  ["yang-s-place", "Yang's Place", "monox", -25.68, -15.11, 0, 921],
  ["derelict-outpost-001-occupied-pyro-i", "Derelict Outpost #001 (Occupied)", "pyro-i", 20.64, -122.56],
  ["derelict-outpost-001-unoccupied", "Derelict Outpost #001 (Unoccupied)", "pyro-i", 33.71, -137.22],
  ["derelict-outpost-002-occupied", "Derelict Outpost #002 (Occupied)", "pyro-i", 20.62, -120.94],
  ["gray-gardens-depot", "Gray Gardens Depot", "pyro-i", -14.25, 162.41],
  ["kopion-lab-01", "Kopion Lab #01", "pyro-i", 32.22, 116.01],
  ["kopion-lab-02", "Kopion Lab #02", "pyro-i", 18.23, 112.75],
  ["kopion-lab-03", "Kopion Lab #03", "pyro-i", 21.53, 131.75],
  ["kopion-lab-04", "Kopion Lab #04", "pyro-i", -30.95, -70.88],
  ["kopion-lab-05", "Kopion Lab #05", "pyro-i", -31.18, -51.81],
  ["kopion-lab-06", "Kopion Lab #06", "pyro-i", -22.36, -60.49],
  ["lazarus-complex-phoenix-i", "Lazarus Complex Phoenix-I", "pyro-i", 31.36, 117.02],
  ["lazarus-complex-phoenix-ii", "Lazarus Complex Phoenix-II", "pyro-i", 18.83, 114.25],
  ["lazarus-complex-phoenix-iii", "Lazarus Complex Phoenix-III", "pyro-i", 21.62, 129.87],
  ["lazarus-complex-tithonus-i", "Lazarus Complex Tithonus-I", "pyro-i", -30.85, -69.64],
  ["lazarus-complex-tithonus-ii", "Lazarus Complex Tithonus-II", "pyro-i", -31.03, -53.27],
  ["lazarus-complex-tithonus-iii", "Lazarus Complex Tithonus-III", "pyro-i", -23.27, -61.02],
  ["remote-outpost-001", "Remote Outpost #001", "pyro-i", 24.95, -119.96],
  ["remote-outpost-002", "Remote Outpost #002", "pyro-i", 25.13, -120.22],
  ["remote-outpost-003", "Remote Outpost #003", "pyro-i", 24.71, -120.25],
  ["remote-outpost-004", "Remote Outpost #004", "pyro-i", 19.71, -121.66],
  ["remote-outpost-005", "Remote Outpost #005", "pyro-i", 19.54, -121.62],
  ["remote-outpost-006", "Remote Outpost #006", "pyro-i", 19.58, -121.9],
  ["remote-outpost-007", "Remote Outpost #007", "pyro-i", 33.53, -136.18],
  ["remote-outpost-008", "Remote Outpost #008", "pyro-i", 33.18, -136.33],
  ["remote-outpost-009", "Remote Outpost #009", "pyro-i", 20.73, -120.12],
  ["rustville", "Rustville", "pyro-i", 24.53, -121.54],
  ["stag-s-rut", "Stag's Rut", "pyro-i", -14.59, 164.44],
  ["chawla-s-beach", "Chawla's Beach", "pyro-iv", 36.11, -160.69],
  ["colonial-bunker-001-pyro-iv", "Colonial Bunker #001", "pyro-iv", 36.56, -161.3],
  ["colonial-bunker-002-pyro-iv", "Colonial Bunker #002", "pyro-iv", 36.52, -160.22],
  ["colonial-bunker-003-pyro-iv", "Colonial Bunker #003", "pyro-iv", 36.39, -161.04],
  ["colonial-bunker-004-pyro-iv", "Colonial Bunker #004", "pyro-iv", 35.75, -161.59],
  ["colonial-bunker-005-pyro-iv", "Colonial Bunker #005", "pyro-iv", 36.15, -161.04],
  ["colonial-outpost-001-pyro-iv", "Colonial Outpost #001", "pyro-iv", 36.7, -161.16],
  ["colonial-outpost-002-pyro-iv", "Colonial Outpost #002", "pyro-iv", 36.63, -160.1],
  ["colonial-outpost-003-pyro-iv", "Colonial Outpost #003", "pyro-iv", 36.74, -160.11],
  ["colonial-outpost-004-pyro-iv", "Colonial Outpost #004", "pyro-iv", 36.66, -159.89],
  ["colonial-outpost-005-pyro-iv", "Colonial Outpost #005", "pyro-iv", 36.16, -160.61],
  ["colonial-outpost-006-pyro-iv", "Colonial Outpost #006", "pyro-iv", 36.33, -160.92],
  ["colonial-outpost-007-pyro-iv", "Colonial Outpost #007", "pyro-iv", 35.89, -161.62],
  ["colonial-outpost-008-pyro-iv", "Colonial Outpost #008", "pyro-iv", 35.9, -161.38],
  ["colonial-outpost-009-pyro-iv", "Colonial Outpost #009", "pyro-iv", 36.13, -161.16],
  ["derelict-outpost-001-occupied-pyro-iv", "Derelict Outpost #001 (occupied)", "pyro-iv", 52.85, -58.71],
  ["derelict-outpost-002-pyro-iv", "Derelict Outpost #002", "pyro-iv", 56.1, -71.74],
  ["derelict-outpost-003-unoccupied", "Derelict Outpost #003 (unoccupied)", "pyro-iv", 55.22, 62.31],
  ["derelict-outpost-004-unoccupied", "Derelict Outpost #004 (unoccupied)", "pyro-iv", -3.3, 112.85],
  ["derelict-outpost-005-pyro-iv", "Derelict Outpost #005", "pyro-iv", -17.49, -66.23],
  ["derelict-outpost-006-pyro-iv", "Derelict Outpost #006", "pyro-iv", -1.57, -105.72],
  ["dinger-s-depot", "Dinger's Depot", "pyro-iv", 55.74, -58.86],
  ["fallow-field", "Fallow Field", "pyro-iv", 54.18, -68.84],
  ["farro-data-center-i", "Farro Data Center I", "pyro-iv", 3.18, -32.49],
  ["farro-data-center-ii", "Farro Data Center II", "pyro-iv", -13.46, 2.76],
  ["farro-data-center-iii", "Farro Data Center III", "pyro-iv", -30.14, 45.12],
  ["farro-data-center-iv", "Farro Data Center IV", "pyro-iv", -45.76, 90.66],
  ["farro-data-center-ix", "Farro Data Center IX", "pyro-iv", -43.55, -61.98],
  ["farro-data-center-v", "Farro Data Center V", "pyro-iv", -9.66, 104.27],
  ["farro-data-center-vi", "Farro Data Center VI", "pyro-iv", -8.55, 74.28],
  ["farro-data-center-vii", "Farro Data Center VII", "pyro-iv", 72.42, 141.25],
  ["farro-data-center-viii", "Farro Data Center VIII", "pyro-iv", 57.68, 36.9],
  ["farro-data-center-x", "Farro Data Center X", "pyro-iv", -69.36, -111.02],
  ["goner-s-deal", "Goner's Deal", "pyro-iv", 55.17, -55.42],
  ["sacren-s-plot", "Sacren's Plot", "pyro-iv", 37.26, -157.54],
  ["blackrock-exchange", "Blackrock Exchange", "terminus", -6.3, 137.96, 0, 1909],
  ["bullock-s-reach", "Bullock's Reach", "terminus", -19.02, 2, 0, 659],
  ["canard-view", "Canard View", "terminus", -20.81, 138.15, 0, 2247],
  ["derelict-outpost-terminus", "Derelict Outpost", "terminus", -10.33, 154.24, 0, 34],
  ["derelict-outpost-terminus-1189", "Derelict Outpost", "terminus", -16.96, 136.84, 0, 34],
  ["derelict-outpost-terminus-1190", "Derelict Outpost", "terminus", -6.62, 156.92, 0, 34],
  ["derelict-outpost-terminus-1193", "Derelict Outpost", "terminus", -18.17, 138.69, 0, 34],
  ["kinder-plots", "Kinder Plots", "terminus", -23.8, 168.58, 0, 1296],
  ["last-landings", "Last Landings", "terminus", -1.58, -177.44, 0, 11],
  ["remote-outpost-terminus", "Remote Outpost", "terminus", -1.92, -176.84, 0, 194],
  ["remote-outpost-terminus-1521", "Remote Outpost", "terminus", -1.36, -178.24, 0, 194],
  ["remote-outpost-terminus-1523", "Remote Outpost", "terminus", -24.3, 171.69, 0, 194],
  ["remote-outpost-terminus-1524", "Remote Outpost", "terminus", -24.11, 172.48, 0, 194],
  ["remote-outpost-terminus-1525", "Remote Outpost", "terminus", -1.49, -178.14, 0, 194],
  ["remote-outpost-terminus-1526", "Remote Outpost", "terminus", -0.7, -177.38, 0, 194],
  ["remote-outpost-terminus-1535", "Remote Outpost", "terminus", -23.46, 170.96, 0, 194],
  ["remote-outpost-terminus-1536", "Remote Outpost", "terminus", -1.44, -177.19, 0, 194],
  ["remote-outpost-terminus-1538", "Remote Outpost", "terminus", -2.03, -177, 0, 194],
  ["remote-outpost-terminus-1539", "Remote Outpost", "terminus", -24.29, 172.39, 0, 194],
  ["remote-outpost-terminus-1540", "Remote Outpost", "terminus", -0.73, -177.47, 0, 194],
  ["remote-outpost-terminus-1543", "Remote Outpost", "terminus", -1.95, -177.39, 0, 194],
  ["remote-outpost-terminus-1550", "Remote Outpost", "terminus", -1.55, -178.23, 0, 194],
  ["remote-outpost-terminus-1553", "Remote Outpost", "terminus", -24.05, 172.32, 0, 194],
  ["remote-outpost-terminus-1555", "Remote Outpost", "terminus", -1.44, -178.21, 0, 194],
  ["remote-outpost-terminus-1556", "Remote Outpost", "terminus", -1.5, -177.14, 0, 194],
  ["remote-outpost-terminus-1562", "Remote Outpost", "terminus", -23.4, 170.83, 0, 194],
  ["remote-outpost-terminus-1564", "Remote Outpost", "terminus", -24.18, 170.87, 0, 194],
  ["remote-outpost-terminus-1571", "Remote Outpost", "terminus", -23.65, 171.81, 0, 194],
  ["remote-outpost-terminus-1578", "Remote Outpost", "terminus", -24.35, 171.6, 0, 194],
  ["rough-landing", "Rough Landing", "terminus", 15.88, -136.48, 0, 36],
  ["scarper-s-turn", "Scarper's Turn", "terminus", 0.05, 172.07, 0, 48],
  ["stonetree", "Stonetree", "terminus", -23.86, 171.63, 0, 1355],
  ["watcher-s-depot", "Watcher's Depot", "terminus", 21.12, -131.82, 0, 1249],
  ["derelict-outpost-vatra", "Derelict Outpost", "vatra", -18.23, 76.12, 0, 1612],
  ["seer-s-canyon", "Seer's Canyon", "vatra", -18.99, 76.01, 0, 1666],
  ["derelict-outpost-vuur", "Derelict Outpost", "vuur", 17.44, -92.74, 0, 1986],
  ["barton-flats-aid-shelter", "Barton Flats Aid Shelter", "aberdeen", -35.54, 75.95, 0, 1057],
  ["boondoggle", "Boondoggle", "aberdeen", -31.66, -54.82, 0, 931],
  ["frontier-fighters-hideout-001-aberdeen", "Frontier Fighters Hideout #001", "aberdeen", 9.11, 75.24, 0, 1322],
  ["frontier-fighters-hideout-002-aberdeen", "Frontier Fighters Hideout #002", "aberdeen", -22.83, 17.7, 0, 1496],
  ["frontier-fighters-hideout-003-aberdeen", "Frontier Fighters Hideout #003", "aberdeen", -11.72, -119.99, 0, 1282],
  ["hdms-anderson", "HDMS-Anderson", "aberdeen", 48.63, 98.5, 0, 1690],
  ["hdms-norgaard", "HDMS-Norgaard", "aberdeen", 28.71, 125.94, 0, 1030],
  ["klescher-borehole-a", "Klescher Borehole A", "aberdeen", -34.71, 78.53, 0, 1012],
  ["klescher-borehole-b", "Klescher Borehole B", "aberdeen", -34.63, 78.54, 0, 1015],
  ["onyx-facility-s1b1", "Onyx Facility S1B1", "aberdeen", 12.37, -29.22, 0, 901],
  ["onyx-facility-s1b10", "Onyx Facility S1B10", "aberdeen", 66.32, -64.9, 0, 992],
  ["onyx-facility-s1b2", "Onyx Facility S1B2", "aberdeen", 25.84, 30.17, 0, 719],
  ["onyx-facility-s1b3", "Onyx Facility S1B3", "aberdeen", -5.33, 115.77, 0, 1146],
  ["onyx-facility-s1b4", "Onyx Facility S1B4", "aberdeen", -19.61, -155.58, 0, 1155],
  ["onyx-facility-s1b5", "Onyx Facility S1B5", "aberdeen", 24.07, -89.22, 0, 1246],
  ["onyx-facility-s1b6", "Onyx Facility S1B6", "aberdeen", 9.49, 150.37, 0, 1410],
  ["onyx-facility-s1b7", "Onyx Facility S1B7", "aberdeen", 3.05, -137.42, 0, 1097],
  ["onyx-facility-s1b8", "Onyx Facility S1B8", "aberdeen", -56.15, 117.31, 0, 975],
  ["onyx-facility-s1b9", "Onyx Facility S1B9", "aberdeen", -14.6, -77.5, 0, 1051],
  ["the-grove", "The Grove", "aberdeen", -23.21, 137.75, 0, 982],
  ["the-sky-scraper", "The Sky Scraper", "arccorp", -17.84, -168.23, 0, 773],
  ["coven", "Coven", "arial", -23.88, 64.74, 0, 568],
  ["frontier-fighters-hideout-001-arial", "Frontier Fighters Hideout #001", "arial", -32.72, -13.48, 0, 597],
  ["frontier-fighters-hideout-002-arial", "Frontier Fighters Hideout #002", "arial", -57.72, 43.02, 0, 1486],
  ["frontier-fighters-hideout-003-arial", "Frontier Fighters Hideout #003", "arial", -36.54, 156.61, 0, 548],
  ["frontier-fighters-hideout-004-arial", "Frontier Fighters Hideout #004", "arial", -47.85, 136.3, 0, 542],
  ["frontier-fighters-hideout-005-arial", "Frontier Fighters Hideout #005", "arial", 57.27, 173.76, 0, 682],
  ["hdms-bezdek", "HDMS-Bezdek", "arial", 46.8, -83.5, 0, 540],
  ["hdms-lathan", "HDMS-Lathan", "arial", 9.3, 5.67, 0, 905],
  ["onyx-facility-s1a1", "Onyx Facility S1A1", "arial", -36.88, -61.74, 0, 481],
  ["onyx-facility-s1a10", "Onyx Facility S1A10", "arial", -4.48, -48.27, 0, 620],
  ["onyx-facility-s1a2", "Onyx Facility S1A2", "arial", 11.7, 67.02, 0, 829],
  ["onyx-facility-s1a3", "Onyx Facility S1A3", "arial", 32.69, 146.12, 0, 1096],
  ["onyx-facility-s1a4", "Onyx Facility S1A4", "arial", 17.58, -137.96, 0, 741],
  ["onyx-facility-s1a5", "Onyx Facility S1A5", "arial", 29.21, 0.27, 0, 838],
  ["onyx-facility-s1a6", "Onyx Facility S1A6", "arial", -23.57, -162.95, 0, 724],
  ["onyx-facility-s1a7", "Onyx Facility S1A7", "arial", -0.98, 148.89, 0, 840],
  ["onyx-facility-s1a8", "Onyx Facility S1A8", "arial", 4.94, 88.04, 0, 870],
  ["onyx-facility-s1a9", "Onyx Facility S1A9", "arial", 40.1, 31.55, 0, 549],
  ["smokestack", "Smokestack", "arial", -1.77, -154.7, 0, 641],
  ["the-dregs", "The Dregs", "arial", 37.54, -58.3, 0, 489],
  ["blighter-s-run", "Blighter's Run", "calliope", 27.42, -14.03, 0, 119],
  ["frontier-fighters-hideout-001-calliope", "Frontier Fighters Hideout #001", "calliope", 25.2, 125.08, 0, 101],
  ["frontier-fighters-hideout-002-calliope", "Frontier Fighters Hideout #002", "calliope", 22.73, 129.84, 0, 170],
  ["frontier-fighters-hideout-003-calliope", "Frontier Fighters Hideout #003", "calliope", 10.53, 144.04, 0, -38],
  ["frontier-fighters-hideout-004-calliope", "Frontier Fighters Hideout #004", "calliope", -5.61, 142.1, 0, 349],
  ["hasbin-hall", "Hasbin Hall", "calliope", -11.23, -39.47, 0, 245],
  ["hasbin-hall-maybe-at-lat-10-long-141", "Hasbin Hall (maybe at Lat -10, Long 141)", "calliope", 20.59, -166.49, 0, 418],
  ["mt-securitycenter-6ee-gvh-9", "MT SecurityCenter 6EE-GVH-9", "calliope", -5.17, 129.93, 0, 251],
  ["mt-securitycenter-ctb-b3u-1", "MT SecurityCenter CTB-B3U-1", "calliope", -6.86, 126.68, 0, 504],
  ["mt-securitycenter-dxc-25g-l", "MT SecurityCenter DXC-25G-L", "calliope", -7.97, 121.7, 0, 75],
  ["mt-securitycenter-fq5-urx-8", "MT SecurityCenter FQ5-URX-8", "calliope", -19.75, 117.95, 0, 342],
  ["mt-securitycenter-h36-ybg-r", "MT SecurityCenter H36-YBG-R", "calliope", -24.96, 108.36, 0, 17],
  ["mt-securitycenter-jwb-d9l-4", "MT SecurityCenter JWB-D9L-4", "calliope", -23.54, 101.84, 0, 69],
  ["mt-securitycenter-kws-gpz-5", "MT SecurityCenter KWS-GPZ-5", "calliope", -30.24, 97.83, 0, 75],
  ["mt-securitycenter-plm-9yw-q", "MT SecurityCenter PLM-9YW-Q", "calliope", -34.09, 101.16, 0, 192],
  ["mt-securitycenter-vd9-87r-p", "MT SecurityCenter VD9-87R-P", "calliope", -23.14, 90.13, 0, 11],
  ["onyx-facility-s4a1", "Onyx Facility S4A1", "calliope", -9.26, -85.02, 0, 195],
  ["onyx-facility-s4a10", "Onyx Facility S4A10", "calliope", 57.17, -63.43, 0, 24],
  ["onyx-facility-s4a2", "Onyx Facility S4A2", "calliope", -29.86, -144.69, 0, 43],
  ["onyx-facility-s4a3", "Onyx Facility S4A3", "calliope", 4.77, 129.73, 0, 6],
  ["onyx-facility-s4a4", "Onyx Facility S4A4", "calliope", 33.97, 33.15, 0, 21],
  ["onyx-facility-s4a5", "Onyx Facility S4A5", "calliope", -31.49, 74.73, 0, 430],
  ["onyx-facility-s4a6", "Onyx Facility S4A6", "calliope", 11.1, 41.87, 0, 3],
  ["onyx-facility-s4a7", "Onyx Facility S4A7", "calliope", -58.38, 10.38, 0, 33],
  ["onyx-facility-s4a8", "Onyx Facility S4A8", "calliope", 36.24, 150.71, 0, 30],
  ["onyx-facility-s4a9", "Onyx Facility S4A9", "calliope", 19.32, 108.16, 0, 192],
  ["rayari-anvik-research-outpost", "Rayari Anvik Research Outpost", "calliope", 20.67, -145.31, 0, -3],
  ["rayari-kaltag-research-outpost", "Rayari Kaltag Research Outpost", "calliope", -31.22, 1.75, 0, 147],
  ["regiment-downs", "Regiment Downs", "calliope", -12.69, 104.86, 0, 112],
  ["shubin-mining-facility-smca-6", "Shubin Mining Facility SMCa-6", "calliope", 5.96, 77.89, 0, 45],
  ["shubin-mining-facility-smca-8", "Shubin Mining Facility SMCa-8", "calliope", -14.08, 46.54, 0, 42],
  ["shubin-processing-facility-spmc-10", "Shubin Processing Facility SPMC-10", "calliope", -11.77, -161.6, 0, 0],
  ["shubin-processing-facility-spmc-11", "Shubin Processing Facility SPMC-11", "calliope", 33.06, -68.85, 0, 215],
  ["shubin-processing-facility-spmc-14", "Shubin Processing Facility SPMC-14", "calliope", 17.19, -5.29, 0, 360],
  ["shubin-processing-facility-spmc-3", "Shubin Processing Facility SPMC-3", "calliope", 2.11, -2.74, 0, 35],
  ["shubin-processing-facility-spmc-5", "Shubin Processing Facility SPMC-5", "calliope", 4.64, 163.85, 0, 281],
  ["spmc-1", "SPMC-1", "calliope", -13.47, -8.51, 0, 223],
  ["abandoned-outpost-cellin", "Abandoned Outpost", "cellin", 29.97, 54.88, 0, 965],
  ["ashburn-channel-aid-shelter", "Ashburn Channel Aid Shelter", "cellin", -8.19, -89.33, 0, 618],
  ["consumption", "Consumption", "cellin", 19.08, -74.85, 0, 354],
  ["fetch", "Fetch", "cellin", -19.01, -11.02, 0, 509],
  ["flanagan-s-ravine-aid-shelter", "Flanagan's Ravine Aid Shelter", "cellin", 19.02, 142.01, 0, 748],
  ["frontier-fighters-hideout-001-cellin", "Frontier Fighters Hideout #001", "cellin", 30.39, -55.99, 0, 242],
  ["frontier-fighters-hideout-002-cellin", "Frontier Fighters Hideout #002", "cellin", 8.03, -16.46, 0, 1107],
  ["frontier-fighters-hideout-003-cellin", "Frontier Fighters Hideout #003", "cellin", -14.75, 39.46, 0, 1126],
  ["frontier-fighters-hideout-004-cellin", "Frontier Fighters Hideout #004", "cellin", -36.76, 136.94, 0, 824],
  ["gallete-family-farms", "Gallete Family Farms", "cellin", 57.67, 129.98, 0, 407],
  ["hickes-research-outpost", "Hickes Research Outpost", "cellin", -87.03, 75.97, 0, 665],
  ["julep-ravine-aid-shelter", "Julep Ravine Aid Shelter", "cellin", -61.38, -153.22, 0, 817],
  ["mogote-aid-shelter", "Mogote Aid Shelter", "cellin", 38.12, 165.66, 0, 630],
  ["nt-999-xv", "NT-999-XV", "cellin", 39.99, 42.65, 0, 578],
  ["onyx-facility-s2a1", "Onyx Facility S2A1", "cellin", 1.63, 94.75, 0, 1134],
  ["onyx-facility-s2a10", "Onyx Facility S2A10", "cellin", -28.06, -60.69, 0, 972],
  ["onyx-facility-s2a2", "Onyx Facility S2A2", "cellin", 14.84, -46.4, 0, 1397],
  ["onyx-facility-s2a3", "Onyx Facility S2A3", "cellin", 71.35, -75.69, 0, 473],
  ["onyx-facility-s2a4", "Onyx Facility S2A4", "cellin", -10.2, -37.07, 0, 671],
  ["onyx-facility-s2a5", "Onyx Facility S2A5", "cellin", -8.22, 94.39, 0, 673],
  ["onyx-facility-s2a6", "Onyx Facility S2A6", "cellin", -12.49, 161.02, 0, 1030],
  ["onyx-facility-s2a7", "Onyx Facility S2A7", "cellin", -23.71, -104.18, 0, 653],
  ["onyx-facility-s2a8", "Onyx Facility S2A8", "cellin", 58.45, -101.26, 0, 457],
  ["onyx-facility-s2a9", "Onyx Facility S2A9", "cellin", -34.17, -129.94, 0, 488],
  ["private-property", "Private Property", "cellin", 39.96, -60.64, 0, 123],
  ["security-post-awala", "Security Post Awala", "cellin", 20.73, 7.76, 0, 822],
  ["security-post-birbari", "Security Post Birbari", "cellin", 18.19, -127.94, 0, 975],
  ["security-post-chilad", "Security Post Chilad", "cellin", 14.89, -152.62, 0, 436],
  ["security-post-criska", "Security Post Criska", "cellin", 3.08, 13.99, 0, 614],
  ["security-post-dipur", "Security Post Dipur", "cellin", -37.87, 16.24, 0, 719],
  ["security-post-gandan", "Security Post Gandan", "cellin", 44.95, -76.21, 0, 678],
  ["security-post-kota", "Security Post Kota", "cellin", 63.43, -54.75, 0, 485],
  ["security-post-lespin", "Security Post Lespin", "cellin", 0.9, -145.16, 0, 1140],
  ["security-post-pakote", "Security Post Pakote", "cellin", 63.04, -37.13, 0, 684],
  ["security-post-saktigar", "Security Post Saktigar", "cellin", 55.98, -29.57, 0, 544],
  ["security-post-sharga", "Security Post Sharga", "cellin", 63.47, -28.4, 0, 1408],
  ["stone-s-throw", "Stone's Throw", "cellin", -39.63, -159.09, 0, 451],
  ["terra-mills-hydrofarm", "Terra Mills HydroFarm", "cellin", 66.51, 15.46, 0, 629],
  ["the-hollows", "The Hollows", "cellin", 39.43, 89.16, 0, 631],
  ["tram-and-myers-mining", "Tram & Myers Mining", "cellin", -22.26, 179.43, 0, 591],
  ["derelict-outpost-1-clio", "Derelict Outpost 1", "clio", 23.56, 133.55, 0, 373],
  ["frontier-fighters-hideout-001-clio", "Frontier Fighters Hideout #001", "clio", 46.61, 105.41, 0, 543],
  ["frontier-fighters-hideout-002-clio", "Frontier Fighters Hideout #002", "clio", 45.2, 103.05, 0, 590],
  ["frontier-fighters-hideout-003-clio", "Frontier Fighters Hideout #003", "clio", 41.9, 115.5, 0, 582],
  ["frontier-fighters-hideout-004-clio", "Frontier Fighters Hideout #004", "clio", 40.67, 120.61, 0, 433],
  ["frontier-fighters-hideout-005-clio", "Frontier Fighters Hideout #005", "clio", 45.43, 133.57, 0, 278],
  ["kant-s-peak", "Kant's Peak", "clio", 47.23, 106.14, 0, 593],
  ["onyx-facility-s4b1", "Onyx Facility S4B1", "clio", 31.36, -11.33, 0, 557],
  ["onyx-facility-s4b10", "Onyx Facility S4B10", "clio", -30.5, 60.76, 0, 6],
  ["onyx-facility-s4b2", "Onyx Facility S4B2", "clio", -23.77, 40.03, 0, 562],
  ["onyx-facility-s4b3", "Onyx Facility S4B3", "clio", -58.38, 104.74, 0, 342],
  ["onyx-facility-s4b4", "Onyx Facility S4B4", "clio", -21.9, -85.86, 0, 565],
  ["onyx-facility-s4b5", "Onyx Facility S4B5", "clio", 17.37, 178.73, 0, 437],
  ["onyx-facility-s4b6", "Onyx Facility S4B6", "clio", 13.51, -132, 0, 22],
  ["onyx-facility-s4b7", "Onyx Facility S4B7", "clio", 30.06, -139.99, 0, 31],
  ["onyx-facility-s4b8", "Onyx Facility S4B8", "clio", 23.2, -88.44, 0, 357],
  ["onyx-facility-s4b9", "Onyx Facility S4B9", "clio", -39.49, -35.33, 0, 112],
  ["rayari-cantwell-research-outpost", "Rayari Cantwell Research Outpost", "clio", 25.04, 135.25, 0, 341],
  ["rayari-mcgrath-research-outpost", "Rayari McGrath Research Outpost", "clio", -3.19, -165.26, 0, 340],
  ["tremonte", "Tremonte", "clio", 18.59, -57.76, 0, 196],
  ["xgr-snake-pit", "XGR - Snake Pit", "clio", -2.32, -166.47, 0, 299],
  ["august-dunlow-spaceport", "August Dunlow Spaceport", "crusader", 44.54, -9.35, 0, 79999],
  ["caplan-circuit", "Caplan Circuit", "crusader", 44.49, -9.41, 0, 77843],
  ["cloudrest-retreat", "Cloudrest Retreat", "crusader", 0.22, -169.13, 0, 81355],
  ["empyrean-park", "Empyrean Park", "crusader", 11.55, 81.51, 0, 88012],
  ["orison-admin-center-platform", "Orison - Admin Center Platform", "crusader", 44.2, -7.87, 0, 83287],
  ["orison-brushwood-platform", "Orison - Brushwood Platform", "crusader", 44.24, -8.14, 0, 78835],
  ["orison-hartmoore-platform", "Orison - Hartmoore Platform", "crusader", 44.16, -7.99, 0, 79198],
  ["orison-solanki-platform", "Orison - Solanki Platform", "crusader", 44.27, -8.31, 0, 76657],
  ["prospect-point", "Prospect Point", "crusader", 62.51, -20.63, 0, 84137],
  ["arccorp-mining-area-141", "ArcCorp Mining Area 141", "daymar", -52.09, 95.75, 0, 22],
  ["bountiful-harvest-hydroponics", "Bountiful Harvest Hydroponics", "daymar", -68.37, -58.05, 0, 20],
  ["brio-s-breaker-yard", "Brio's Breaker Yard", "daymar", 36.01, -137.71, 0, 718],
  ["cp-betty-dr2026", "CP Betty DR2026", "daymar", -4.36, -41.77, 0, 0],
  ["derelict-outpost-001", "Derelict Outpost #001", "daymar", 48.87, -49.95, 0, 214],
  ["derelict-outpost-002-daymar", "Derelict Outpost #002", "daymar", 49.6, 88.73, 0, 439],
  ["derelict-outpost-003", "Derelict Outpost #003", "daymar", -33.4, -50.32, 0, 87],
  ["derelict-outpost-004", "Derelict Outpost #004", "daymar", -45.36, 150.38, 0, 29],
  ["derelict-outpost-005-daymar", "Derelict Outpost #005", "daymar", 36.71, -136.28, 0, 340],
  ["derelict-outpost-006-daymar", "Derelict Outpost #006", "daymar", 35.44, -75.99, 0, 673],
  ["dunlow-ridge-aid-shelter", "Dunlow Ridge Aid Shelter", "daymar", 14.77, 100.46, 0, 442],
  ["eager-flats-aid-shelter", "Eager Flats Aid Shelter", "daymar", 40.03, -27.62, 0, 572],
  ["frontier-fighters-hideout-001-daymar", "Frontier Fighters Hideout #001", "daymar", -19.94, -42.82, 0, 89],
  ["frontier-fighters-hideout-002-daymar", "Frontier Fighters Hideout #002", "daymar", -5.18, -5.67, 0, 532],
  ["frontier-fighters-hideout-003-daymar", "Frontier Fighters Hideout #003", "daymar", -17.06, 45.69, 0, 187],
  ["frontier-fighters-hideout-004-daymar", "Frontier Fighters Hideout #004", "daymar", -21.77, -12.81, 0, 251],
  ["hospice", "Hospice", "daymar", -75.84, 97.15, 0, 497],
  ["jumptown", "JumpTown", "daymar", -30, 71.66, 0, 258],
  ["kudre-ore", "Kudre Ore", "daymar", -38.8, -50.38, 0, 13],
  ["minlo-spire", "Minlo Spire", "daymar", 45.71, -81.06, 0, 71],
  ["nt-999-xvi", "NT-999-XVI", "daymar", -4.71, 31.55, 0, 415],
  ["nuen-waste-management", "Nuen Waste Management", "daymar", 4.95, 93.69, 0, 54],
  ["onyx-facility-s2b1", "Onyx Facility S2B1", "daymar", -2.58, -34.82, 0, 118],
  ["onyx-facility-s2b10", "Onyx Facility S2B10", "daymar", 54, -116.89, 0, 76],
  ["onyx-facility-s2b2", "Onyx Facility S2B2", "daymar", 8.66, -120.1, 0, 404],
  ["onyx-facility-s2b3", "Onyx Facility S2B3", "daymar", -28.78, 12.3, 0, 72],
  ["onyx-facility-s2b4", "Onyx Facility S2B4", "daymar", 22.65, -1.18, 0, 163],
  ["onyx-facility-s2b5", "Onyx Facility S2B5", "daymar", 64.11, 17.98, 0, 68],
  ["onyx-facility-s2b6", "Onyx Facility S2B6", "daymar", 64.63, 166.64, 0, 124],
  ["onyx-facility-s2b7", "Onyx Facility S2B7", "daymar", 23.81, 116.17, 0, 17],
  ["onyx-facility-s2b8", "Onyx Facility S2B8", "daymar", -7.49, 133.39, 0, 742],
  ["onyx-facility-s2b9", "Onyx Facility S2B9", "daymar", -28.76, -153.26, 0, -54],
  ["security-post-dawu", "Security Post Dawu", "daymar", 3.57, -61.89, 0, 197],
  ["security-post-erden", "Security Post Erden", "daymar", 6.25, -67, 0, 45],
  ["security-post-menian", "Security Post Menian", "daymar", -12.23, -65.61, 0, 816],
  ["security-post-moluto", "Security Post Moluto", "daymar", -49.44, 10.13, 0, 51],
  ["security-post-prashad", "Security Post Prashad", "daymar", 37.77, 163.66, 0, 130],
  ["security-post-reawick", "Security Post Reawick", "daymar", -17.28, -68.11, 0, 735],
  ["security-post-tavan", "Security Post Tavan", "daymar", -16.13, -57.01, 0, 657],
  ["security-post-thaquray", "Security Post Thaquray", "daymar", 72.27, -94.45, 0, 385],
  ["security-post-ulaga", "Security Post Ulaga", "daymar", -13.69, -58.32, 0, 729],
  ["security-post-yafa", "Security Post Yafa", "daymar", -9.43, -59.04, 0, 646],
  ["shubin-mining-facility-scd-1", "Shubin Mining Facility SCD-1", "daymar", 48.52, -49.89, 0, 313],
  ["tamdon-plains-aid-shelter", "Tamdon Plains Aid Shelter", "daymar", -61.64, -169.96, 0, 288],
  ["the-garden", "The Garden", "daymar", 39.07, 140.18, 0, 124],
  ["tpf", "TPF", "daymar", -45.37, 79.65, 0, 34],
  ["wailing-rock", "Wailing Rock", "daymar", 8.66, 2.82, 0, -18],
  ["wolf-point-aid-shelter", "Wolf Point Aid Shelter", "daymar", 18.93, 90.91, 0, 63],
  ["yadar-valley", "Yadar Valley", "daymar", 37.83, 137.47, 0, 146],
  ["adair-s-retreal", "Adair's Retreal", "euterpe", 4.9, -1.23, 0, 415],
  ["bud-s-growery", "Bud's Growery", "euterpe", 32.72, -73.76, 0, 256],
  ["derelict-outpost-1-euterpe", "Derelict Outpost 1", "euterpe", 4.42, 89.78, 0, 312],
  ["devlin-scrap-and-salvage", "Devlin Scrap & Salvage", "euterpe", 7, 85.97, 0, 304],
  ["frontier-fighters-hideout-001-euterpe", "Frontier Fighters Hideout #001", "euterpe", 11.94, 123.87, 0, 379],
  ["frontier-fighters-hideout-002-euterpe", "Frontier Fighters Hideout #002", "euterpe", 6.39, 117.32, 0, 270],
  ["frontier-fighters-hideout-003-euterpe", "Frontier Fighters Hideout #003", "euterpe", -2.92, 98.54, 0, 123],
  ["frontier-fighters-hideout-004-euterpe", "Frontier Fighters Hideout #004", "euterpe", 10.27, 151.95, 0, 341],
  ["onyx-facility-s4c1", "Onyx Facility S4C1", "euterpe", 29.95, 29.65, 0, 166],
  ["onyx-facility-s4c10", "Onyx Facility S4C10", "euterpe", -9.1, -87.59, 0, 390],
  ["onyx-facility-s4c2", "Onyx Facility S4C2", "euterpe", 12.06, -33.77, 0, 126],
  ["onyx-facility-s4c3", "Onyx Facility S4C3", "euterpe", 31.28, -174.26, 0, 358],
  ["onyx-facility-s4c4", "Onyx Facility S4C4", "euterpe", -18.95, 121.43, 0, 112],
  ["onyx-facility-s4c5", "Onyx Facility S4C5", "euterpe", -33.27, -94.77, 0, 395],
  ["onyx-facility-s4c6", "Onyx Facility S4C6", "euterpe", 4.56, 28.13, 0, 272],
  ["onyx-facility-s4c7", "Onyx Facility S4C7", "euterpe", -44.82, 80.2, 0, 73],
  ["onyx-facility-s4c8", "Onyx Facility S4C8", "euterpe", -33.76, 136.25, 0, 447],
  ["onyx-facility-s4c9", "Onyx Facility S4C9", "euterpe", 73.32, 157.96, 0, 397],
  ["shanks", "Shanks", "euterpe", -1.13, 140.83, 0, 460],
  ["the-icebreaker", "The Icebreaker", "euterpe", 18.2, 102, 0, 233],
  ["broken-patch", "Broken Patch", "hurston", -32.86, -151.52, 0, 2438],
  ["covalex-distribution-centre-s1dc06", "Covalex Distribution Centre S1DC06", "hurston", 42.09, 1.19, 0, 1199],
  ["cutter-s-rig-ocean-forge", "Cutter's Rig (Ocean Forge)", "hurston", 60.18, -156.22, 0, 0],
  ["derelict-outpost-1-hurston", "Derelict Outpost 1", "hurston", -1.65, -112.1, 0, 2],
  ["derelict-outpost-10-hurston", "Derelict Outpost 10", "hurston", 66.51, -50.6, 0, 1157],
  ["derelict-outpost-2-hurston", "Derelict Outpost 2", "hurston", 35.33, -114.91, 0, 1278],
  ["derelict-outpost-3", "Derelict Outpost 3", "hurston", 80.68, -153.34, 0, 535],
  ["derelict-outpost-4", "Derelict Outpost 4", "hurston", 51.64, 111.72, 0, 1233],
  ["derelict-outpost-5", "Derelict Outpost 5", "hurston", -2.97, 105.12, 0, 1643],
  ["derelict-outpost-6-hurston", "Derelict Outpost 6", "hurston", -12.32, 110.8, 0, 184],
  ["derelict-outpost-7-hurston", "Derelict Outpost 7", "hurston", 35.23, -109.96, 0, 5],
  ["derelict-outpost-8-hurston", "Derelict Outpost 8", "hurston", 42.48, -117.11, 0, 3],
  ["derelict-outpost-9-hurston", "Derelict Outpost 9", "hurston", 86.54, -105.22, 0, 684],
  ["dupree-industrial-manufacturing-facility", "Dupree Industrial Manufacturing Facility", "hurston", 3.93, -76.13, 0, 1279],
  ["echo-isle", "Echo Isle", "hurston", -60.69, -145.82, 0, 261],
  ["finn-s-foley-hidden-tent-under-a-rock", "Finn's Foley Hidden Tent under a rock", "hurston", 73.86, -134.93, 0, 1667],
  ["finn-s-folly-hydrona-farm", "Finn's Folly (Hydrona Farm)", "hurston", 73.83, -134.82, 0, 1618],
  ["greycat-stanton-i-production-complex-b", "Greycat Stanton I Production Complex-B", "hurston", 39.48, -121.83, 0, 826],
  ["hdms-edmond", "HDMS-Edmond", "hurston", 38.38, -111.28, 0, 55],
  ["hdms-hadley", "HDMS-Hadley", "hurston", -31.2, -43, 0, 967],
  ["hdms-oparei", "HDMS-Oparei", "hurston", -55.89, -172.56, 0, 123],
  ["hdms-pinewood", "HDMS-Pinewood", "hurston", 8.61, 5.22, 0, 955],
  ["hdms-stanhope", "HDMS-Stanhope", "hurston", 47.3, 163, 0, 211],
  ["hdms-thedus", "HDMS-Thedus", "hurston", 5.82, 63.56, 0, 827],
  ["hdof-palomar", "HDOF-Palomar", "hurston", -39.74, -5.53, 0, 1509],
  ["hdpc-cassillo", "HDPC-Cassillo", "hurston", -0.13, 142.07, 0, 1158],
  ["hdpc-farnesway", "HDPC-Farnesway", "hurston", 81.71, 26.31, 0, 19],
  ["hdrso-baier", "HDRSO-Baier", "hurston", 58.16, 145.19, 0, 1772],
  ["hdrso-bardie", "HDRSO-Bardie", "hurston", 52.57, 133.63, 0, 1021],
  ["hdrso-bersch", "HDRSO-Bersch", "hurston", 52.74, 136.09, 0, 47],
  ["hdrso-bowes", "HDRSO-Bowes", "hurston", 52.2, 135.32, 0, 62],
  ["hdrso-brel", "HDRSO-Brel", "hurston", 54.32, 135.98, 0, 1788],
  ["hdrso-cronshaw", "HDRSO-Cronshaw", "hurston", 55.36, 137.82, 0, 2261],
  ["hdrso-foster", "HDRSO-Foster", "hurston", 56.56, 137.51, 0, 1857],
  ["hdrso-franz", "HDRSO-Franz", "hurston", 54.16, 140.65, 0, 1724],
  ["hdrso-giblin", "HDRSO-Giblin", "hurston", 53.12, 155.86, 0, 2632],
  ["hdrso-hosley", "HDRSO-Hosley", "hurston", -0.05, -170.04, 0, 1224],
  ["hdrso-malloy", "HDRSO-Malloy", "hurston", 2.28, -169.11, 0, 872],
  ["hdrso-marling", "HDRSO-Marling", "hurston", -9.85, -151.21, 0, 879],
  ["hdrso-mckuen", "HDRSO-McKuen", "hurston", -11.43, -148.34, 0, 178],
  ["hdrso-newman", "HDRSO-Newman", "hurston", -10.23, -145.14, 0, 87],
  ["hdrso-olliff", "HDRSO-Olliff", "hurston", -11.76, -143.39, 0, 180],
  ["hdrso-pearce", "HDRSO-Pearce", "hurston", -10.89, -143.1, 0, 26],
  ["hdrso-sheppard", "HDRSO-Sheppard", "hurston", -8.68, -142.67, 0, 382],
  ["hdrso-simms", "HDRSO-Simms", "hurston", -11.16, -139.99, 0, 4],
  ["hdrso-stott", "HDRSO-Stott", "hurston", -11.46, -133.66, 0, 353],
  ["hdrso-tillman", "HDRSO-Tillman", "hurston", 0.58, -136.72, 0, 1941],
  ["hdrso-walker", "HDRSO-Walker", "hurston", -0.92, -127.53, 0, 1608],
  ["hdrso-wyatt", "HDRSO-Wyatt", "hurston", -7.37, -124.84, 0, 1332],
  ["hdsf-adlai", "HDSF-Adlai", "hurston", 32.48, -106.3, 0, 1399],
  ["hdsf-barnabas", "HDSF-Barnabas", "hurston", -14.61, 157.8, 0, 5],
  ["hdsf-breckinridge", "HDSF-Breckinridge", "hurston", -28.5, 129.33, 0, 1183],
  ["hdsf-colfax", "HDSF-Colfax", "hurston", -11.74, 23.05, 0, 1462],
  ["hdsf-damaris", "HDSF-Damaris", "hurston", -8.15, 154.93, 0, 2139],
  ["hdsf-elbridge", "HDSF-Elbridge", "hurston", 18.09, 61.82, 0, 914],
  ["hdsf-hendricks", "HDSF-Hendricks", "hurston", -14.03, -86.24, 0, 980],
  ["hdsf-hiram", "HDSF-Hiram", "hurston", 7.03, -161.41, 0, 1923],
  ["hdsf-hobart", "HDSF-Hobart", "hurston", 24.24, 122.65, 0, 728],
  ["hdsf-ishmael", "HDSF-Ishmael", "hurston", 71.95, -149.27, 0, 1620],
  ["hdsf-millerand", "HDSF-Millerand", "hurston", 7.32, 148.59, 0, 1189],
  ["hdsf-rufus", "HDSF-Rufus", "hurston", -86.24, 169.99, 0, 598],
  ["hdsf-sherman", "HDSF-Sherman", "hurston", 9.68, -24.3, 0, 1080],
  ["hdsf-tamar", "HDSF-Tamar", "hurston", -34.97, -81.49, 0, 633],
  ["hdsf-tompkins", "HDSF-Tompkins", "hurston", 35.4, 62.65, 0, 806],
  ["hdsf-zacharias", "HDSF-Zacharias", "hurston", -62.02, 57.95, 0, 2011],
  ["lorville-outskirts", "Lorville Outskirts", "hurston", 35.02, -114.01, 0, 841],
  ["lowdown", "Lowdown", "hurston", -26.62, 95.99, 0, 1692],
  ["ludlow-garagetown", "Ludlow (GarageTown)", "hurston", 6.37, -151.97, 0, 1644],
  ["maker-s-point", "Maker's Point", "hurston", 78.44, 140.2, 0, 63],
  ["picker-s-field", "Picker's Field", "hurston", -43.28, 158.9, 0, 785],
  ["rappel", "Rappel", "hurston", 41.51, -61.93, 0, 1710],
  ["reclamation-and-disposal-orinth", "Reclamation & Disposal Orinth", "hurston", 37.42, -89.92, 0, 58],
  ["rico-s-remains", "Rico's Remains", "hurston", 83.05, -168.69, 0, 1135],
  ["sakura-sun-magnolia-workcenter", "Sakura Sun Magnolia Workcenter", "hurston", -26.55, -104.85, 0, 126],
  ["trilo", "Trilo", "hurston", 6.6, -64.97, 0, 2008],
  ["weeping-cove", "Weeping Cove", "hurston", 60.1, -155.99, 0, 4],
  ["zephyr-windmill", "Zephyr (Windmill)", "hurston", 80.11, -51.02, 0, 1564],
  ["derelict-outpost-1-ita", "Derelict Outpost #1", "ita", 13.95, -124.34, 0, 227],
  ["derelict-outpost-2-ita", "Derelict Outpost #2", "ita", 25.78, 76.25, 0, 139],
  ["frontier-fighters-hideout-001-ita", "Frontier Fighters Hideout #001", "ita", -29.24, 166.27, 0, 1774],
  ["frontier-fighters-hideout-002-ita", "Frontier Fighters Hideout #002", "ita", 16.58, 24.74, 0, 493],
  ["hdms-ryder", "HDMS-Ryder", "ita", 13.1, -123.73, 0, 168],
  ["hdms-woodruff", "HDMS-Woodruff", "ita", 40.34, 62.41, 0, 153],
  ["onyx-facility-s1d1", "Onyx Facility S1D1", "ita", 50.76, -65.1, 0, 47],
  ["onyx-facility-s1d10", "Onyx Facility S1D10", "ita", 54.1, -154.6, 0, -100],
  ["onyx-facility-s1d2", "Onyx Facility S1D2", "ita", 11.95, -25.64, 0, 312],
  ["onyx-facility-s1d3", "Onyx Facility S1D3", "ita", -21.42, 22.05, 0, 193],
  ["onyx-facility-s1d4", "Onyx Facility S1D4", "ita", 12.2, 165.31, 0, 136],
  ["onyx-facility-s1d5", "Onyx Facility S1D5", "ita", -24.65, -121.76, 0, 776],
  ["onyx-facility-s1d6", "Onyx Facility S1D6", "ita", 33.48, -121.86, 0, 500],
  ["onyx-facility-s1d7", "Onyx Facility S1D7", "ita", -0.74, 89.37, 0, 248],
  ["onyx-facility-s1d8", "Onyx Facility S1D8", "ita", 69.4, 118.69, 0, 122],
  ["onyx-facility-s1d9", "Onyx Facility S1D9", "ita", 31.32, -96.3, 0, 207],
  ["the-shades", "The Shades", "ita", -28.54, 54.05, 0, 129],
  ["thimblerig", "Thimblerig", "ita", -36.58, -145.66, 0, 259],
  ["arccorp-security-post-011", "ArcCorp Security Post 011", "lyria", 0.06, 158.51, 0, 1116],
  ["arccorp-security-post-017", "ArcCorp Security Post 017", "lyria", 27.35, 174.54, 0, 1086],
  ["arccorp-security-post-024", "ArcCorp Security Post 024", "lyria", 26.9, 177.79, 0, 1035],
  ["arccorp-security-post-029", "ArcCorp Security Post 029", "lyria", 34.57, 171.47, 0, 1125],
  ["arccorp-security-post-033", "ArcCorp Security Post 033", "lyria", 40.1, 169.9, 0, 1190],
  ["arccorp-security-post-038", "ArcCorp Security Post 038", "lyria", 38.81, 172.19, 0, 1201],
  ["arccorp-security-post-042", "ArcCorp Security Post 042", "lyria", 37.91, -171.52, 0, 917],
  ["arccorp-security-post-045", "ArcCorp Security Post 045", "lyria", 35.01, -170.19, 0, 1036],
  ["arccorp-security-post-052", "ArcCorp Security Post 052", "lyria", 38.33, -157.11, 0, 996],
  ["arccorp-security-post-059", "ArcCorp Security Post 059", "lyria", 49.99, 98.47, 0, 1265],
  ["arccorp-security-post-060", "ArcCorp Security Post 060", "lyria", 50.14, 96.83, 0, 1134],
  ["balto-s-blind", "Balto's Blind", "lyria", 0.15, -111.2, 0, 872],
  ["buckets", "Buckets", "lyria", -23.52, -160.69, 0, 1235],
  ["burnout", "Burnout", "lyria", 17.69, 179.7, 0, 1124],
  ["derelict-outpost-1-lyria", "Derelict Outpost 1", "lyria", 21.25, 150.01, 0, 790],
  ["downlow", "Downlow", "lyria", -7.39, -13.25, 0, 1093],
  ["elsewhere", "Elsewhere", "lyria", -12.96, -17.95, 0, 1180],
  ["frontier-fighters-hideout-001-lyria", "Frontier Fighters Hideout #001", "lyria", 9.57, 153.46, 0, 991],
  ["frontier-fighters-hideout-002-lyria", "Frontier Fighters Hideout #002", "lyria", 11.97, 155.53, 0, 1122],
  ["frontier-fighters-hideout-003-lyria", "Frontier Fighters Hideout #003", "lyria", 7.14, 164.56, 0, 1235],
  ["frontier-fighters-hideout-004-lyria", "Frontier Fighters Hideout #004", "lyria", 4.82, 165.07, 0, 1204],
  ["frontier-fighters-hideout-005-lyria", "Frontier Fighters Hideout #005", "lyria", 1.12, 168.82, 0, 1219],
  ["frontier-fighters-hideout-006-lyria", "Frontier Fighters Hideout #006", "lyria", -0.84, 168.49, 0, 982],
  ["frontier-fighters-hideout-007", "Frontier Fighters Hideout #007", "lyria", -11.65, -171.28, 0, 1118],
  ["humboldt-mines", "Humboldt Mines", "lyria", -30.13, -88.43, 0, 1188],
  ["last-day", "Last Day", "lyria", -53.26, 135.25, 0, 1123],
  ["launch-pad", "Launch Pad", "lyria", 4.22, -163.05, 0, 1157],
  ["loveridge-mineral-reserve", "Loveridge Mineral Reserve", "lyria", 6.4, 35.18, 0, 830],
  ["onyx-facility-s3a1", "Onyx Facility S3A1", "lyria", -24.64, 118.52, 0, 997],
  ["onyx-facility-s3a10", "Onyx Facility S3A10", "lyria", 67.57, -38.84, 0, 720],
  ["onyx-facility-s3a2", "Onyx Facility S3A2", "lyria", 17.13, 76.12, 0, 899],
  ["onyx-facility-s3a3", "Onyx Facility S3A3", "lyria", -19.62, -132.61, 0, 1011],
  ["onyx-facility-s3a4", "Onyx Facility S3A4", "lyria", -48.54, 4.49, 0, 965],
  ["onyx-facility-s3a5", "Onyx Facility S3A5", "lyria", 14.15, -72.06, 0, 1169],
  ["onyx-facility-s3a6", "Onyx Facility S3A6", "lyria", 17.11, -140.63, 0, 1107],
  ["onyx-facility-s3a7", "Onyx Facility S3A7", "lyria", 32.3, 140.81, 0, 981],
  ["onyx-facility-s3a8", "Onyx Facility S3A8", "lyria", -13.35, 42.55, 0, 943],
  ["onyx-facility-s3a9", "Onyx Facility S3A9", "lyria", 22.03, 1.22, 0, 1201],
  ["operations-depot-lyria", "Operations Depot Lyria", "lyria", 48.35, -173.27, 0, 948],
  ["rock-bottom", "Rock Bottom", "lyria", 43.69, 59.71, 0, 897],
  ["shubin-mining-facility-sal-2", "Shubin Mining Facility SAL-2", "lyria", 44.42, -19.59, 0, 855],
  ["shubin-mining-facility-sal-5", "Shubin Mining Facility SAL-5", "lyria", 55.96, 38.63, 0, 1249],
  ["shubin-processing-facility-spal-12", "Shubin Processing Facility SPAL-12", "lyria", 17.35, 144.27, 0, 922],
  ["shubin-processing-facility-spal-16", "Shubin Processing Facility SPAL-16", "lyria", 69.75, -121.18, 0, 726],
  ["shubin-processing-facility-spal-21", "Shubin Processing Facility SPAL-21", "lyria", 83.92, 145.42, 0, 975],
  ["shubin-processing-facility-spal-3", "Shubin Processing Facility SPAL-3", "lyria", -21.29, 176.9, 0, 993],
  ["shubin-processing-facility-spal-7", "Shubin Processing Facility SPAL-7", "lyria", 54.01, -73.27, 0, 1166],
  ["shubin-processing-facility-spal-9", "Shubin Processing Facility SPAL-9", "lyria", 2.13, -49.05, 0, 957],
  ["teddy-s-playhouse", "Teddy's Playhouse", "lyria", -33.29, 59.33, 0, 829],
  ["the-orphanage", "The Orphanage", "lyria", 54.4, 134.85, 0, 1067],
  ["the-pit", "The Pit", "lyria", 66.26, 49.06, 0, 954],
  ["wheeler-s", "Wheeler's", "lyria", -14.78, -104.27, 0, 985],
  ["world-s-end", "World's End", "lyria", 38.18, -62.15, 0, 1218],
  ["frontier-fighters-hideout-001-magda", "Frontier Fighters Hideout #001", "magda", 39.74, -176.59, 0, 206],
  ["frontier-fighters-hideout-002-magda", "Frontier Fighters Hideout #002", "magda", -1.32, 21.69, 0, 277],
  ["gonzo", "Gonzo", "magda", -16.52, -15.4, 0, 80],
  ["hdms-hahn", "HDMS-Hahn", "magda", 16.23, -116.76, 0, 28],
  ["hdms-perlman", "HDMS-Perlman", "magda", -20.01, 116.04, 0, 213],
  ["nevermind", "Nevermind", "magda", 34.79, -139.89, 0, 53],
  ["onyx-facility-s1c1", "Onyx Facility S1C1", "magda", 56.24, -3.51, 0, 88],
  ["onyx-facility-s1c10", "Onyx Facility S1C10", "magda", 30.8, -69.66, 0, 205],
  ["onyx-facility-s1c2", "Onyx Facility S1C2", "magda", -3.78, 53.88, 0, -54],
  ["onyx-facility-s1c3", "Onyx Facility S1C3", "magda", 26.5, 153.61, 0, 279],
  ["onyx-facility-s1c4", "Onyx Facility S1C4", "magda", -20.41, -127.82, 0, -5],
  ["onyx-facility-s1c5", "Onyx Facility S1C5", "magda", -43.19, -82.1, 0, 171],
  ["onyx-facility-s1c6", "Onyx Facility S1C6", "magda", -5.01, -115.04, 0, 206],
  ["onyx-facility-s1c7", "Onyx Facility S1C7", "magda", 62.66, -92.94, 0, 285],
  ["onyx-facility-s1c8", "Onyx Facility S1C8", "magda", -50.17, 98.46, 0, 25],
  ["onyx-facility-s1c9", "Onyx Facility S1C9", "magda", 1.97, -31.46, 0, 118],
  ["rastar-location-0", "Rastar-location-0", "magda", 6.71, 86.21, 0, 156],
  ["astor-s-clearing", "Astor's Clearing", "microtech", -5.82, 144.5, 0, 346],
  ["bloodshot-ridge", "BloodShot Ridge", "microtech", 5.83, -42.59, 0, 2096],
  ["calhoun-pass-emergency-shelter", "Calhoun Pass Emergency Shelter", "microtech", 1.82, -20.34, 0, 1022],
  ["clear-view-emergency-shelter", "Clear View Emergency Shelter", "microtech", 23.15, -131.53, 0, 9],
  ["covalex-distribution-centre-s4dc05", "Covalex Distribution Centre S4DC05", "microtech", -16.86, 110.32, 0, 450],
  ["cry-astro-processing-plant-19-02", "Cry-Astro Processing Plant 19-02", "microtech", 54.28, -0.08, 0, 419],
  ["cry-astro-processing-plant-34-12", "Cry-Astro Processing Plant 34-12", "microtech", -20.52, -109.73, 0, 490],
  ["derelict-outpost-1-microtech", "Derelict Outpost #1", "microtech", 5.39, -98.92, 0, 772],
  ["derelict-outpost-10-microtech", "Derelict Outpost #10", "microtech", 62.95, 22.28, 0, 254],
  ["derelict-outpost-2-microtech", "Derelict Outpost #2", "microtech", -21.83, 119.59, 0, 206],
  ["derelict-outpost-3-east-babbage", "Derelict Outpost #3 (East Babbage)", "microtech", 48.87, 42.04, 0, 968],
  ["derelict-outpost-4-west-babbage", "Derelict Outpost #4 (West Babbage)", "microtech", 47.17, 34.67, 0, 65],
  ["derelict-outpost-5-at-the-river", "Derelict Outpost #5 (at the river)", "microtech", 24.55, 27.26, 0, 481],
  ["derelict-outpost-6-microtech", "Derelict Outpost #6", "microtech", 50.89, 34.93, 0, 1391],
  ["derelict-outpost-7-microtech", "Derelict Outpost #7", "microtech", 0.51, -88.82, 0, 962],
  ["derelict-outpost-8-microtech", "Derelict Outpost #8", "microtech", 7.93, -47.53, 0, 1023],
  ["derelict-outpost-9-microtech", "Derelict Outpost #9", "microtech", 73.14, 33.24, 0, 172],
  ["drifters", "Drifters", "microtech", -39.77, 115.55, 0, 1036],
  ["dunboro", "Dunboro", "microtech", 0.64, 137.33, 0, 875],
  ["frostbite", "FrostBite", "microtech", -21.16, 54.71, 0, 1496],
  ["greycat-stanton-iv-production-complex-a", "Greycat Stanton IV Production Complex-A", "microtech", -63.5, -161.56, 0, 218],
  ["harper-s-point", "Harper's Point", "microtech", 7.36, 133.81, 0, 1229],
  ["hela-s-regret", "Hela's Regret", "microtech", -29.36, -139.91, 0, 99],
  ["kelo-bottom", "Kelo Bottom", "microtech", -6.68, 25.67, 0, 1246],
  ["microtech-logistics-depot-s4ld01", "Microtech Logistics Depot S4LD01", "microtech", -1.1, 27.87, 0, 905],
  ["microtech-logistics-depot-s4ld13", "Microtech Logistics Depot S4LD13", "microtech", 30.38, -12.01, 0, 82],
  ["moreland-hills", "Moreland Hills", "microtech", 10.24, 132.46, 0, 1228],
  ["mt-datacenter-2ub-rb9-5", "MT DataCenter 2UB-RB9-5", "microtech", -23.43, 8.77, 0, 181],
  ["mt-datacenter-4hj-lve-a", "MT DataCenter 4HJ-LVE-A", "microtech", -14.8, 95.98, 0, 894],
  ["mt-datacenter-5wq-r2v-c", "MT DataCenter 5WQ-R2V-C", "microtech", -16.2, 2.4, 0, 438],
  ["mt-datacenter-8fk-q2x-k", "MT DataCenter 8FK-Q2X-K", "microtech", -88.71, 7.39, 0, 980],
  ["mt-datacenter-d79-ecg-r", "MT DataCenter D79-ECG-R", "microtech", -68.39, 56.94, 0, 129],
  ["mt-datacenter-e2q-nsg-y", "MT DataCenter E2Q-NSG-Y", "microtech", -20.73, 11.54, 0, 514],
  ["mt-datacenter-kh3-aae-l", "MT DataCenter KH3-AAE-L", "microtech", -22.01, 120.33, 0, 1556],
  ["mt-datacenter-l8p-juc-8-offline", "MT DataCenter L8P-JUC-8 (Offline)", "microtech", -76.41, 111.61, 0, 91],
  ["mt-datacenter-qvx-j88-j", "MT DataCenter QVX-J88-J", "microtech", -22.28, 105.52, 0, 1271],
  ["mt-datacenter-tmg-xev-2", "MT DataCenter TMG-XEV-2", "microtech", 80.07, 158.8, 0, 1004],
  ["mt-opcenter-tli-4", "MT OpCenter TLI-4", "microtech", -84.62, 43.23, 0, 898],
  ["mt-securitycenter-4hj-lve-a", "MT SecurityCenter 4HJ-LVE-A", "microtech", -68.4, 86.46, 0, 923],
  ["mt-securitycenter-9pl-q42-k", "MT SecurityCenter 9PL-Q42-K", "microtech", -70.61, 96.79, 0, 153],
  ["mt-securitycenter-9wb-hv7-p", "MT SecurityCenter 9WB-HV7-P", "microtech", -69.58, 120.43, 0, 1071],
  ["mt-securitycenter-bh5-keh-6", "MT SecurityCenter BH5-KEH-6", "microtech", -67.4, 131.1, 0, 1077],
  ["mt-securitycenter-d66-crw-f", "MT SecurityCenter D66-CRW-F", "microtech", -49.01, 90.4, 0, 268],
  ["mt-securitycenter-drc-f2s-6", "MT SecurityCenter DRC-F2S-6", "microtech", -40.99, 95.68, 0, 408],
  ["mt-securitycenter-e6c-brt-m", "MT SecurityCenter E6C-BRT-M", "microtech", -26.3, 85.95, 0, 1519],
  ["mt-securitycenter-gws-nm3-e", "MT SecurityCenter GWS-NM3-E", "microtech", -5.22, 72.77, 0, 1115],
  ["mt-securitycenter-oee-5rg-5", "MT SecurityCenter OEE-5RG-5", "microtech", -21.94, 79.18, 0, 560],
  ["mt-securitycenter-slp-vc3-w", "MT SecurityCenter SLP-VC3-W", "microtech", -16.7, 80.49, 0, 491],
  ["mt-securitycenter-udb-24w-2", "MT SecurityCenter UDB-24W-2", "microtech", -12.18, 83.76, 0, 831],
  ["mt-securitycenter-xgt-33w-7", "MT SecurityCenter XGT-33W-7", "microtech", 26.71, 89.38, 0, 1179],
  ["nuiqsut-emergency-shelter", "Nuiqsut Emergency Shelter", "microtech", -38.84, -15.48, 0, 17],
  ["outpost-54", "Outpost 54", "microtech", -83.43, 7.27, 0, 932],
  ["point-wain-emergency-shelter", "Point Wain Emergency Shelter", "microtech", 37.64, -142.28, 0, 1686],
  ["raven-s-roost", "Raven's Roost", "microtech", 68.69, -11.99, 0, 1104],
  ["rayari-deltana-research-outpost", "Rayari Deltana Research Outpost", "microtech", 18.44, -136.95, 0, 1044],
  ["razor-s-edge", "Razor's Edge", "microtech", 10.32, 132.53, 0, 1633],
  ["river-rapids-run-finish", "River Rapids Run Finish", "microtech", 24.46, 23.58, 0, 25],
  ["sakura-sun-goldenrod-workcenter", "Sakura Sun Goldenrod Workcenter", "microtech", -20.07, -100.63, 0, 499],
  ["shubin-mining-facility-sm0-10", "Shubin Mining Facility SM0-10", "microtech", 17.38, -84.86, 0, 357],
  ["shubin-mining-facility-sm0-13", "Shubin Mining Facility SM0-13", "microtech", 5.6, -99.99, 0, 1195],
  ["shubin-mining-facility-sm0-18", "Shubin Mining Facility SM0-18", "microtech", 2.51, -22.94, 0, 225],
  ["shubin-mining-facility-sm0-22", "Shubin Mining Facility SM0-22", "microtech", 34.62, -88.31, 0, 34],
  ["the-barrens", "The Barrens", "microtech", -0.1, -76.6, 0, 496],
  ["the-necropolis", "The Necropolis", "microtech", 79.98, -68.56, 0, 915],
  ["ako-s-return", "Ako's Return", "wala", 31.39, 19.1, 0, -760],
  ["arccorp-mining-area-045", "ArcCorp Mining Area 045", "wala", 2.15, 177.14, 0, 349],
  ["arccorp-mining-area-048", "ArcCorp Mining Area 048", "wala", -44.01, 151.25, 0, -408],
  ["arccorp-mining-area-056", "ArcCorp Mining Area 056", "wala", 63.38, -23.28, 0, 169],
  ["arccorp-mining-area-061", "ArcCorp Mining Area 061", "wala", -28.08, -94.86, 0, -1402],
  ["arccorp-processing-center-115", "ArcCorp Processing Center 115", "wala", 5.65, 169.76, 0, 222],
  ["arccorp-processing-center-123", "ArcCorp Processing Center 123", "wala", 8.76, -62.18, 0, 177],
  ["arccorp-security-post-066", "ArcCorp Security Post 066", "wala", 0.29, -163.82, 0, 117],
  ["arccorp-security-post-074", "ArcCorp Security Post 074", "wala", 5.41, -147.26, 0, -24],
  ["arccorp-security-post-078", "ArcCorp Security Post 078", "wala", -5.58, 51.14, 0, -411],
  ["arccorp-security-post-087", "ArcCorp Security Post 087", "wala", -3.42, 43.1, 0, 1028],
  ["arccorp-security-post-089", "ArcCorp Security Post 089", "wala", 9.52, 73.96, 0, 62],
  ["arccorp-security-post-092", "ArcCorp Security Post 092", "wala", 1.46, 68.34, 0, -355],
  ["arccorp-security-post-094-wala", "ArcCorp Security Post 094", "wala", 2.82, 76.02, 0, 137],
  ["arccorp-security-post-094-wala-474", "ArcCorp Security Post 094", "wala", -7.79, 47.93, 0, 137],
  ["arccorp-security-post-108", "ArcCorp Security Post 108", "wala", 24.52, 75.27, 0, 185],
  ["arccorp-security-post-111", "ArcCorp Security Post 111", "wala", -18.58, 47.08, 0, -256],
  ["derelict-outpost-1-wala", "Derelict Outpost 1", "wala", 1.17, 174.96, 0, 369],
  ["frontier-fighters-hideout-001-wala", "Frontier Fighters Hideout #001", "wala", -27.58, 54.19, 0, 572],
  ["frontier-fighters-hideout-002-wala", "Frontier Fighters Hideout #002", "wala", -34.57, 52.71, 0, -275],
  ["frontier-fighters-hideout-003-wala", "Frontier Fighters Hideout #003", "wala", -34.13, 43.25, 0, -163],
  ["frontier-fighters-hideout-004-wala", "Frontier Fighters Hideout #004", "wala", -30.52, 40.98, 0, 547],
  ["frontier-fighters-hideout-005-wala", "Frontier Fighters Hideout #005", "wala", -20.13, 33.48, 0, 473],
  ["frontier-fighters-hideout-006-wala", "Frontier Fighters Hideout #006", "wala", -8.98, 27.24, 0, 140],
  ["good-times-temple", "Good Times Temple", "wala", 41.43, 122.26, 0, 137],
  ["lost-and-found", "Lost and Found", "wala", 62.61, 61.31, 0, 313],
  ["onyx-facility-s3b1", "Onyx Facility S3B1", "wala", -17.59, 18.02, 0, 708],
  ["onyx-facility-s3b10", "Onyx Facility S3B10", "wala", 16.8, -23.55, 0, 780],
  ["onyx-facility-s3b2", "Onyx Facility S3B2", "wala", 20.24, 6.63, 0, -496],
  ["onyx-facility-s3b3", "Onyx Facility S3B3", "wala", -15.42, -139.83, 0, -423],
  ["onyx-facility-s3b4", "Onyx Facility S3B4", "wala", -17.58, 85.05, 0, 315],
  ["onyx-facility-s3b5", "Onyx Facility S3B5", "wala", 27.16, -152.21, 0, -309],
  ["onyx-facility-s3b6", "Onyx Facility S3B6", "wala", 11.22, 106.98, 0, 162],
  ["onyx-facility-s3b7", "Onyx Facility S3B7", "wala", 0.77, 129.79, 0, 498],
  ["onyx-facility-s3b8", "Onyx Facility S3B8", "wala", 22.46, 40.81, 0, -164],
  ["onyx-facility-s3b9", "Onyx Facility S3B9", "wala", -9.45, -68.53, 0, 298],
  ["paradise-cove-old-location", "Paradise Cove (old Location)", "wala", 34.97, -69.85, 0, 256],
  ["samson-and-son-s-salvage-yard-old", "Samson & Son's Salvage Yard (old)", "wala", 3.9, 98.68, 0, -58],
  ["scuttle", "Scuttle", "wala", -5.41, -87.95, 0, -787],
  ["shady-glen-farms", "Shady Glen Farms", "wala", 17.98, 94.38, 0, 621],
  ["washout", "Washout", "wala", 18.59, 138.22, 0, 479],
  ["wiley-flats", "Wiley Flats", "wala", -32.03, -164.32, 0, 325],
  ["afterlife", "Afterlife", "yela", 18.45, -148.9, 0, 35],
  ["arccorp-mining-area-157", "ArcCorp Mining Area 157", "yela", 44.73, 88.45, 0, 76],
  ["aston-ridge-aid-shelter", "Aston Ridge Aid Shelter", "yela", -48.04, 6.6, 0, 62],
  ["benson-mining-outpost", "Benson Mining Outpost", "yela", -26.59, -79.92, 0, 46],
  ["connor-s", "Connor's", "yela", 22.15, -118.79, 0, 311],
  ["deakins-research-outpost", "Deakins Research Outpost", "yela", 2.43, -42.24, 0, 91],
  ["derelict-outpost-002-yela", "Derelict Outpost #002", "yela", -89.61, -129.72, 0, 104],
  ["derelict-outpost-1-yela", "Derelict Outpost 1", "yela", 28.58, -83.82, 0, 553],
  ["frontier-fighters-hideout-001-yela", "Frontier Fighters Hideout #001", "yela", 57.63, 100.53, 0, 421],
  ["frontier-fighters-hideout-002-yela", "Frontier Fighters Hideout #002", "yela", -11.93, 177.91, 0, 404],
  ["frontier-fighters-hideout-003-yela", "Frontier Fighters Hideout #003", "yela", -13.51, 129.43, 0, 430],
  ["frontier-fighters-hideout-004-yela", "Frontier Fighters Hideout #004", "yela", -29.87, 51.94, 0, 130],
  ["frontier-fighters-hideout-005-yela", "Frontier Fighters Hideout #005", "yela", -29.26, 47.74, 0, 17],
  ["half-stack", "Half Stack", "yela", -39.5, -2.42, 0, 17],
  ["kosso-basin-aid-shelter", "Kosso Basin Aid Shelter", "yela", 67.03, -104.84, 0, 143],
  ["mainline", "Mainline", "yela", -8.46, 102.79, 0, 266],
  ["nakamura-valley-aid-shelter", "Nakamura Valley Aid Shelter", "yela", 15.12, 155.77, 0, 201],
  ["nt-999-xx", "NT-999-XX", "yela", 45.75, -160.21, 0, 195],
  ["nt-999-xxii", "NT-999-XXII", "yela", -75.55, 45.71, 0, 247],
  ["onyx-facility-s2c1", "Onyx Facility S2C1", "yela", -7.05, -14.18, 0, 249],
  ["onyx-facility-s2c10", "Onyx Facility S2C10", "yela", 25.44, -44.8, 0, 457],
  ["onyx-facility-s2c2", "Onyx Facility S2C2", "yela", -54.31, 60.4, 0, 137],
  ["onyx-facility-s2c3", "Onyx Facility S2C3", "yela", -12.03, -10.94, 0, 20],
  ["onyx-facility-s2c4", "Onyx Facility S2C4", "yela", 0.14, 33.87, 0, 553],
  ["onyx-facility-s2c5", "Onyx Facility S2C5", "yela", 17.88, 10.58, 0, 26],
  ["onyx-facility-s2c6", "Onyx Facility S2C6", "yela", 13.78, -66.64, 0, 215],
  ["onyx-facility-s2c7", "Onyx Facility S2C7", "yela", 53.73, -71.11, 0, 28],
  ["onyx-facility-s2c8", "Onyx Facility S2C8", "yela", 6.1, -138.61, 0, 62],
  ["onyx-facility-s2c9", "Onyx Facility S2C9", "yela", -18.91, -97.68, 0, 497],
  ["rolo-s-crater", "Rolo's Crater", "yela", -43.28, -123.05, 0, 414],
  ["security-pos-thasik", "Security Pos tHasik", "yela", 42.92, 24.6, 0, 54],
  ["security-post-iteke", "Security Post Iteke", "yela", 45.03, 28.87, 0, 19],
  ["security-post-klipra", "Security Post Klipra", "yela", 45.67, 33.51, 0, 253],
  ["security-post-moka", "Security Post Moka", "yela", 42.15, 36.06, 0, 134],
  ["security-post-opal", "Security Post Opal", "yela", -33.99, 21.77, 0, 81],
  ["security-post-peska", "Security Post Peska", "yela", 45.79, 50.36, 0, 474],
  ["security-post-triolet", "Security Post Triolet", "yela", 51.7, 51.26, 0, 453],
  ["security-post-walvis", "Security Post Walvis", "yela", 52.1, 57.8, 0, 7],
  ["security-post-wan", "Security Post Wan", "yela", -46.61, 165.69, 0, 15],
  ["talarine-divide-aid-shelter", "Talarine Divide Aid Shelter", "yela", 5.67, 93.91, 0, 45],
  ["utopia", "Utopia", "yela", -89.66, -95.33, 0, 85]
];

// shared/location/geo.ts
var toBody = (r) => ({
  id: r[0],
  name: r[1],
  system: r[2],
  centre: { x: r[3], y: r[4], z: r[5] },
  radius: r[6],
  zone: r[7],
  hours: r[8],
  turn: r[9],
  sunLon: r[10],
  sunDec: r[11]
});
var ALL_BODIES = BODIES.map(toBody);
var EPOCH = Date.UTC(2020, 0, 1);
var NUM = "(-?\\d{1,15}(?:\\.\\d{1,12})?(?:[eE][+-]?\\d{1,3})?)";
var LINE = new RegExp(`^Coordinates:\\s*x:\\s*${NUM}\\s+y:\\s*${NUM}\\s+z:\\s*${NUM}\\s*$`);
var HEIGHTS = new Map(SURFACE_PLACES.flatMap(([id, , , , , , h]) => h === void 0 ? [] : [[id, h]]));

// shared/location/carry.ts
var LOST_MS = 10 * 6e4;
var STRAIGHT_MS = 5 * 6e4;
var TURN_DOUBT_M = { yela: 16e3, adir: 27e4, vuur: 145e3, fuego: Math.round(Math.PI * 465670) };

// shared/telemetry/ship-seats.json
var ship_seats_default = { ships: {
  AEGS_Avenger_Stalker: [["AEGS_Avenger_SCItem_Seat_Pilot", 100, 62.9]],
  AEGS_Avenger_Titan_Renegade: [["AEGS_Avenger_SCItem_Seat_Pilot", 100, 63.1]],
  AEGS_Eclipse: [["AEGS_Eclipse_SCItem_Seat_Pilot", 99.9, 76.8]],
  AEGS_Gladius: [["AEGS_Gladius_SCItem_Seat_Pilot", 100, 63.7]],
  AEGS_Gladius_Valiant: [["AEGS_Gladius_SCItem_Seat_Pilot", 100.1, 64.6]],
  AEGS_Hammerhead_GS: [["AEGS_Hammerhead_GS_SeatDashboard_Pilot", 98.2, 52.5], ["AEGS_Hammerhead_GS_SeatDashboard_CoPilot", 101.7, 52.5], ["AEGS_Hammerhead_GS_SCItem_Turret_Side_FrontLeft", 78, 52.3], ["AEGS_Hammerhead_GS_SCItem_Turret_Side_FrontRight", 122, 52.3], ["AEGS_Hammerhead_GS_SCItem_Turret_Side_BackLeft", 73.3, 97.6], ["AEGS_Hammerhead_GS_SCItem_Turret_Side_BackRight", 126.7, 97.6], ["AEGS_Hammerhead_GS_SCItem_Turret_Top", 100, 102.8], ["AEGS_Hammerhead_GS_SCItem_Turret_Rear", 100, 153.4]],
  AEGS_Idris_M: [["AEGS_Idris_SCItem_Seat_Captain", 100, 113.8], ["AEGS_Idris_SCItem_Seat_Pilot", 99, 113.1], ["AEGS_Idris_SCItem_Seat_CoPilot", 101, 113], ["AEGS_Idris_SCItem_Seat_Comms", 97.9, 114.9], ["AEGS_Idris_SCItem_Seat_Tactical", 102.1, 114.9], ["AEGS_Idris_SCItem_Seat_Science", 97.8, 116.9], ["AEGS_Idris_SCItem_Seat_Security", 102.2, 116.9], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Left", 97.4, 124.1], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Right", 102.6, 124.1], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Left_Back", 97.4, 126.1], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Right_Back", 102.6, 126.1], ["AEGS_Idris_SCItem_Turret_Large", 100, 46.7], ["AEGS_Idris_SCItem_Turret_Upper_Front_Left", 79.3, 108.9], ["AEGS_Idris_SCItem_Turret_Upper_Front_Right", 120.7, 108.9], ["AEGS_Idris_SCItem_Turret_Lower_Short_Right", 110.6, 103.1], ["AEGS_Idris_SCItem_Turret_Lower_Short_Left", 89.4, 103.1], ["AEGS_Idris_SCItem_Turret_Upper_Rear_Left", 79.3, 127.2], ["AEGS_Idris_SCItem_Turret_Upper_Rear_Right", 120.7, 127.2], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.5, 107.3], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.5, 103.6], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.5, 100]],
  AEGS_Idris_P: [["AEGS_Idris_SCItem_Seat_Captain", 100, 112.7], ["AEGS_Idris_SCItem_Seat_Pilot", 99, 112], ["AEGS_Idris_SCItem_Seat_CoPilot", 101, 111.9], ["AEGS_Idris_SCItem_Seat_Comms", 97.9, 113.8], ["AEGS_Idris_SCItem_Seat_Tactical", 102.1, 113.8], ["AEGS_Idris_SCItem_Seat_Science", 97.7, 115.9], ["AEGS_Idris_SCItem_Seat_Security", 102.3, 115.9], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Left", 97.4, 123.2], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Right", 102.6, 123.2], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Left_Back", 97.4, 125.3], ["AEGS_Idris_SCItem_Seat_Bridge_Rear_Right_Back", 102.6, 125.3], ["AEGS_Idris_SCItem_Turret_Large_P", 100, 44.1], ["AEGS_Idris_SCItem_Turret_Upper_Front_Left", 78.8, 107.7], ["AEGS_Idris_SCItem_Turret_Upper_Front_Right", 121.1, 107.7], ["AEGS_Idris_SCItem_Turret_Lower_Short_Right", 110.8, 101.8], ["AEGS_Idris_SCItem_Turret_Lower_Short_Left", 89.2, 101.8], ["AEGS_Idris_SCItem_Turret_Upper_Rear_Left", 78.8, 126.5], ["AEGS_Idris_SCItem_Turret_Upper_Rear_Right", 121.1, 126.5], ["AEGS_Idris_SCItem_Turret_Lower", 100, 157.9], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.8, 106.1], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.8, 102.3], ["AEGS_Idris_ATC_Seat_NoArmrests", 110.8, 98.6]],
  AEGS_Javelin: [["AEGS_Javelin_SCItem_Seat_Pilot", 107, 108.3], ["AEGS_Javelin_SCItem_Seat_CoPilot", 108.3, 108.3], ["AEGS_Javelin_SCItem_Seat_Captain", 107.6, 108.9], ["AEGS_Javelin_SCItem_Seat_Captain_Console", 107.6, 109.9], ["AEGS_Javelin_SCItem_Seat_Bridge_Left", 105.4, 111.4], ["AEGS_Javelin_SCItem_Seat_Bridge_Left_RemoteTurret", 105.9, 112.8], ["AEGS_Javelin_SCItem_Seat_Bridge_Right_Tactical", 109.9, 111.4], ["AEGS_Javelin_SCItem_Seat_Bridge_Right_RemoteTurret", 109.3, 112.8], ["AEGS_Javelin_SCItem_Turret_Manned_Left", 91.5, 74.9], ["AEGS_Javelin_SCItem_Turret_Manned", 108.3, 74.9], ["AEGS_Javelin_SCItem_Turret_Manned", 91.5, 74.9], ["AEGS_Javelin_SCItem_Turret_Manned_Left", 108.3, 74.9], ["AEGS_Javelin_SCItem_Turret_Lower_Manned", 99.9, 96.5], ["AEGS_Javelin_SCItem_Turret_Lower_Manned", 99.9, 103.5], ["AEGS_Javelin_SCItem_Turret_Lower_Manned", 99.9, 110.4]],
  AEGS_Reclaimer: [["AEGS_Reclaimer_Seat_Pilot", 97, 39.6], ["AEGS_Reclaimer_Seat_CoPilot", 98.5, 39.6], ["AEGS_Reclaimer_Seat_Drone_Left", 99.7, 66.4], ["AEGS_Reclaimer_Seat_Drone_Right", 98.2, 66.4], ["AEGS_Reclaimer_Seat_TractorBeam_Left", 96.2, 46], ["AEGS_Reclaimer_Seat_TractorBeam_Right", 99.3, 46], ["AEGS_Reclaimer_SCItem_Engineer_Console", 100, 58.9], ["AEGS_Reclaimer_Scanning_Console", 100.4, 53.2], ["AEGS_Reclaimer_Scanning_Console_2", 100.4, 53.2], ["AEGS_Reclaimer_Remote_Turret_Console", 100.4, 53.2], ["AEGS_Reclaimer_Remote_Turret_Console_2", 100.4, 53.2], ["AEGS_Reclaimer_SCItem_Turret", 100, 54.9]],
  AEGS_Redeemer: [["AEGS_Redeemer_SCItem_Seat_Pilot", 100, 45.7], ["AEGS_Redeemer_Front_SCItem_Turret", 100, 63.1], ["AEGS_Redeemer_Rear_SCItem_Turret", 100, 101.4], ["AEGS_Redeemer_SCItem_Support_Seat_Front", 96.9, 56.1], ["AEGS_Redeemer_SCItem_Support_Seat_Rear", 103, 56.4]],
  AEGS_Retaliator: [["AEGS_Retaliator_SCItem_Seat_Pilot", 100, 47.1], ["AEGS_Retaliator_SCItem_Turret_Upper", 100, 63.4], ["AEGS_Retaliator_SCItem_Turret_Lower", 100, 51.7], ["AEGS_Retaliator_SCItem_Turret_Upper_Rear_Right", 110.2, 123.5], ["AEGS_Retaliator_SCItem_Turret_Upper_Rear_Left", 89.8, 123.5], ["AEGS_Retaliator_SCItem_Turret_Lower_Rear", 100, 125.2]],
  AEGS_Sabre: [["AEGS_Sabre_SCItem_Seat_Pilot", 99.9, 53.7]],
  AEGS_Sabre_Comet: [["AEGS_Sabre_SCItem_Seat_Pilot", 100.1, 53.7]],
  AEGS_Sabre_Firebird: [["AEGS_Sabre_Firebird_SCItem_Seat_Pilot", 100, 50.4]],
  AEGS_Sabre_Peregrine: [["AEGS_Sabre_Peregrine_SCItem_Seat_Pilot", 100.1, 52]],
  AEGS_Sabre_Raven: [["AEGS_Sabre_Raven_SCItem_Seat_Pilot", 100, 52.1]],
  AEGS_Sabre_Raven_EX: [["AEGS_Sabre_Raven_EX_Seat_Pilot", 100, 52.1]],
  AEGS_Tiburon: [["AEGS_Tiburon_SeatDashboard_Pilot", 98.3, 56.7], ["AEGS_Tiburon_SeatDashboard_Copilot", 101.7, 56.7], ["AEGS_Hammerhead_GS_SCItem_Turret_Rear", 100, 153.7], ["AEGS_Tiburon_SCItem_Remote_Turret_Seat", 89.4, 56.1], ["AEGS_Tiburon_SCItem_Remote_Turret_Seat_Right", 110.6, 56.1], ["AEGS_Tiburon_SCItem_Remote_Turret_Seat", 74.6, 99.8], ["AEGS_Tiburon_SCItem_Remote_Turret_Seat_Right", 125.4, 99.8]],
  AEGS_Vanguard: [["AEGS_Vanguard_SCItem_Seat_Pilot", 99.9, 63.1], ["AEGS_Vanguard_SCItem_Engineer_Console", 104.8, 84], ["AEGS_Vanguard_SCItem_Turret", 99.9, 84.5]],
  AEGS_Vanguard_Harbinger: [["AEGS_Vanguard_SCItem_Seat_Pilot", 99.9, 63.1], ["AEGS_Vanguard_Harbinger_SCItem_Turret", 99.9, 84.5]],
  AEGS_Vanguard_Hoplite: [["AEGS_Vanguard_SCItem_Seat_Pilot", 100.1, 63.1], ["AEGS_Vanguard_SCItem_Turret", 100.1, 84.5]],
  AEGS_Vanguard_Sentinel: [["AEGS_Vanguard_SCItem_Seat_Pilot", 99.9, 65.8], ["AEGS_Vanguard_SCItem_Turret", 99.9, 86.6], ["AEGS_Vanguard_Sentinel_SCItem_Engineer_Console", 93.8, 87.2]],
  ANVL_Arrow: [["ANVL_Arrow_Seat_Pilot", 100, 60.5]],
  ANVL_Asgard: [["ANVL_Asgard_SCItem_Seat_Pilot", 99.8, 46.1], ["ANVL_Asgard_Turret_Bubble", 99.8, 59.3]],
  ANVL_Auxilia: [["ANVL_Spartan_SCItem_Seat_Driver", 100, 55]],
  ANVL_Ballista: [["ANVL_Ballista_SCItem_Seat_Driver", 100, 55], ["ANVL_Ballista_SCItem_Seat_Gunner", 100, 105.3]],
  ANVL_C8R_Pisces: [["ANVL_Pisces_C8R_Seat_Pilot", 100, 65.3]],
  ANVL_C8X_Pisces_Expedition: [["ANVL_Pisces_SCItem_Seat_Pilot", 100, 65.3]],
  ANVL_Carrack: [["ANVL_Carrack_SCItem_Seat_Pilot", 100, 47.6], ["ANVL_Carrack_SCItem_Seat_CoPilot", 97.9, 49], ["ANVL_Carrack_SCItem_Seat_CoPilot", 102.1, 49], ["ANVL_Carrack_SCItem_Seat_Support_Left", 96.8, 53.7], ["ANVL_Carrack_SCItem_Seat_Support_Right", 103.2, 53.7], ["ANVL_Carrack_SCItem_Bridge_Console", 100, 46.1], ["ANVL_Carrack_SCItem_Turret_Side_Left", 66.3, 122.4], ["ANVL_Carrack_SCItem_Turret_Side_Right", 133.7, 122.4], ["ANVL_Valkyrie_Turret_Bubble", 100, 130.6], ["ANVL_Carrack_SCItem_Turret_Bubble", 100, 130.6], ["ANVL_Carrack_SCItem_Cart_Console", 100, 138.7], ["ANVL_Carrack_SCItem_Seat_Drone_Left", 107.6, 68.7], ["ANVL_Carrack_SCItem_Seat_Drone_Right", 107.6, 82.3]],
  ANVL_Centurion: [["ANVL_Centurion_SCItem_Seat_Driver", 100, 55.3], ["ANVL_Centurion_SCItem_SeatDashboard_Gunner", 100, 105.9]],
  ANVL_Gladiator: [["ANVL_Gladiator_SCItem_Seat_Pilot", 100, 73.4], ["ANVL_Gladiator_SCItem_Turret", 100, 82.4]],
  ANVL_Hawk: [["ANVL_Hawk_Seat_Pilot", 100.1, 74.5]],
  ANVL_Hornet_F7A_Mk1: [["ANVL_Hornet_F7A_Mk1_Seat_Pilot", 99.9, 63.1]],
  ANVL_Hornet_F7A_Mk2: [["ANVL_Hornet_F7C_Mk2_Seat_Pilot", 99.9, 67.5]],
  ANVL_Hornet_F7C: [["ANVL_Hornet_Seat_Pilot", 100.1, 64.1]],
  ANVL_Hornet_F7CM: [["ANVL_Hornet_F7CM_Seat_Copilot", 99.9, 68.1], ["ANVL_Hornet_F7CM_Seat_Pilot", 99.9, 60.3]],
  ANVL_Hornet_F7CM_Heartseeker: [["ANVL_Hornet_F7CM_Seat_Copilot", 99.9, 68.2], ["ANVL_Hornet_F7CM_Seat_Pilot", 99.9, 60.4]],
  ANVL_Hornet_F7CM_Mk2: [["ANVL_Hornet_F7CM_Mk2_Seat_Pilot", 99.9, 64.9], ["ANVL_Hornet_F7CM_Mk2_Seat_Copilot", 99.9, 72.6]],
  ANVL_Hornet_F7CR: [["ANVL_Hornet_Seat_Pilot", 100.1, 68.2]],
  ANVL_Hornet_F7CR_Mk2: [["ANVL_Hornet_F7C_Mk2_Seat_Pilot", 99.9, 69.6]],
  ANVL_Hornet_F7CS_Mk2: [["ANVL_Hornet_F7C_Mk2_Seat_Pilot", 100.1, 67.5]],
  ANVL_Hurricane: [["ANVL_Hurricane_SCItem_Seat_Pilot", 100, 64.7], ["ANVL_Hurricane_SCItem_Turret", 100, 117.2]],
  ANVL_Liberator: [["ANVL_Liberator_Seat_Pilot", 117.5, 77.9], ["ANVL_Liberator_SCItem_SeatDashboard_Gunner", 115.7, 79.9], ["ANVL_Liberator_Turret_Top", 119.3, 106.7]],
  ANVL_Lightning_F8C: [["ANVL_Lightning_F8_SCItem_Seat_Pilot", 99.9, 52.6]],
  ANVL_Paladin: [["ANVL_Paladin_Pilot_Seat", 97.6, 46.6], ["ANVL_Paladin_co_pilot_seat", 102.3, 46.6], ["ANVL_Paladin_SCItem_Remote_Turret_Seat", 97.6, 51.2], ["ANVL_Paladin_SCItem_Remote_Turret_Seat_Right", 102.3, 51.2]],
  ANVL_Terrapin: [["ANVL_Terrapin_SCItem_Seat_Pilot", 99.9, 50], ["ANVL_Terrapin_SCItem_Seat_Support", 99.9, 102]],
  ANVL_Terrapin_Medic: [["ANVL_Terrapin_SCItem_Seat_Pilot", 100, 50.2]],
  ANVL_Valkyrie: [["ANVL_Valkyrie_SCItem_Seat_Pilot", 100, 46.9], ["ANVL_Valkyrie_Turret_Top", 100.1, 97], ["ANVL_Valkyrie_Turret_Bubble", 100, 60.9], ["ANVL_Valkyrie_Turret_Console_Left", 95.5, 73.5], ["ANVL_Valkyrie_Turret_Console_Right", 104.4, 73.5]],
  ARGO_ATLS_GEO: [["ARGO_ATLS_GEO_SCItem_Seat_Driver", 99.9, 103]],
  ARGO_ATLS_GEO_IKTI_NTLS: [["ARGO_ATLS_IKTI_SCItem_Seat_Driver", 100, 109.7]],
  ARGO_CSV_Cargo: [["ARGO_CSV_Seat_Driver", 100.1, 81]],
  ARGO_MOLE: [["ARGO_MOLE_SCItem_Seat", 97.1, 48.7], ["ARGO_MOLE_SCItem_CoPilot_Seat", 102.9, 48.7], ["ARGO_MOLE_Turret_Front", 100, 70.9], ["ARGO_MOLE_Turret_Left", 90.1, 114.5], ["ARGO_MOLE_Turret_Right", 109.9, 114.5]],
  ARGO_MOTH: [["ARGO_MOTH_SCItem_Seat", 97.2, 54.6], ["ARGO_MOTH_SCItem_CoPilot_Seat", 102.7, 54.6], ["ARGO_MOTH_Turret_Right", 109.4, 117], ["ARGO_MOTH_Turret_Left", 90.6, 117], ["ARGO_MOTH_Turret_Front", 100, 75.7]],
  ARGO_MPUV: [["ARGO_MPUV_1T_SCItem_Seat_Pilot", 100.1, 61.8]],
  ARGO_MPUV_1T: [["ARGO_MPUV_1T_SCItem_Seat_Pilot", 100, 61.6]],
  ARGO_MPUV_Transport: [["ARGO_MPUV_SCItem_Seat_Pilot", 100, 61]],
  ARGO_RAFT: [["ARGO_RAFT_SCItem_Seat_Pilot", 96.7, 49.1], ["ARGO_RAFT_SCItem_Seat_CoPilot", 103.3, 49.1], ["ARGO_RAFT_SCItem_Seat_Cargo", 100, 107.1]],
  ARGO_SRV: [["ARGO_SRV_SCItem_Seat", 100, 46.3]],
  BANU_Defender: [["BANU_Defender_Seat"], ["BANU_Defender_Seat_Right"]],
  CNOU_HoverQuad: [["CNOU_HoverQuad_SCItem_Seat_Pilot", 100, 126.9]],
  CNOU_Mustang_Alpha: [["CNOU_Mustang_Seat_Pilot", 99.9, 59.2]],
  CNOU_Mustang_Delta: [["CNOU_Mustang_Seat_Pilot", 99.9, 59.1]],
  CNOU_Mustang_Gamma: [["CNOU_Mustang_Seat_Pilot", 99.9, 56.1]],
  CNOU_Nomad: [["CNOU_Nomad_Seat_Pilot", 100, 45]],
  CRUS_Intrepid: [["CRUS_Intrepid_Seat_Pilot", 89.2, 53.2]],
  CRUS_Spirit_A1: [["CRUS_Spirit_Seat_Pilot", 97.6, 47.4], ["CRUS_Spirit_Seat_Copilot", 102.3, 47.4]],
  CRUS_Spirit_C1: [["CRUS_Spirit_Seat_Pilot", 97.7, 47.4], ["CRUS_Spirit_Seat_Copilot_C1", 102.4, 47.4]],
  CRUS_Star_Runner: [["CRUS_Star_Runner_Seat_Pilot", 97.9, 43.8], ["CRUS_Star_Runner_Seat_CoPilot", 101.9, 43.8], ["CRUS_Star_Runner_Turret_Bottom", 99.9, 108.5], ["CRUS_Star_Runner_Turret_Top", 99.9, 113.1], ["CRUS_Star_Runner_Seat_Scanning", 74.8, 102.8]],
  CRUS_Starfighter_Inferno: [["CRUS_Starfighter_SCItem_Seat_Pilot", 99.9, 57.9]],
  CRUS_Starfighter_Ion: [["CRUS_Starfighter_SCItem_Seat_Pilot", 99.9, 58]],
  CRUS_Starlifter_A2: [["CRUS_Starlifter_SCItem_Seat_CoPilot", 101.3, 43.6], ["CRUS_Starlifter_SCItem_Seat_Pilot", 98.6, 43.6], ["CRUS_Starlifter_SCItem_Turret_Seat_Bridge", 100, 53.3], ["CRUS_Starlifter_SCItem_Turret_Seat_Left", 82.1, 107.9], ["CRUS_Starlifter_SCItem_Turret_Seat_Right", 87.3, 107.9], ["CRUS_Starlifter_SCItem_Turret_Seat_Left", 82.1, 111.9], ["CRUS_Starlifter_SCItem_Turret_Seat_Right", 87.3, 111.9]],
  CRUS_Starlifter_C2: [["CRUS_Starlifter_SCItem_Seat_CoPilot", 101.3, 43.6], ["CRUS_Starlifter_SCItem_Seat_Pilot", 98.7, 43.6]],
  CRUS_Starlifter_M2: [["CRUS_Starlifter_SCItem_Seat_CoPilot", 101.3, 43.6], ["CRUS_Starlifter_SCItem_Seat_Pilot", 98.6, 43.6], ["CRUS_Starlifter_SCItem_Turret_Seat_Bridge", 100, 53.3]],
  DRAK_Buccaneer: [["DRAK_Buccaneer_SCItem_Seat_Pilot", 99.9, 72.8]],
  DRAK_Caterpillar: [["DRAK_Caterpillar_SCItem_Seat_TractorBeam", 110.6, 111.7], ["DRAK_Caterpillar_SCItem_Seat_Engineering", 97.3, 138.9], ["DRAK_Caterpillar_SCItem_Turret_Top", 97.3, 55], ["DRAK_Caterpillar_SCItem_Turret_Bottom", 97.3, 127], ["DRAK_Command_Module_SCItem_SeatDashboard_Pilot", 97.3, 90.4], ["DRAK_Command_Module_SCItem_SeatDashboard_CoPilot", 97.3, 93], ["DRAK_Command_Module_SCItem_Seat_Console", 97.3, 89.9]],
  DRAK_Clipper: [["DRAK_Clipper_Pilot_Seat", 91, 72.3]],
  DRAK_Corsair: [["DRAK_Corsair_Turret_Manned", 76.4, 71.8], ["DRAK_Corsair_Turret_Manned", 96.8, 71.8], ["DRAK_Corsair_Seat_Pilot", 84.6, 53.4], ["DRAK_Corsair_Seat_Copilot", 84.6, 57.2]],
  DRAK_Cutlass_Black: [["DRAK_Cutlass_Seat_Pilot", 100, 46.4], ["DRAK_Cutlass_Seat_CoPilot", 100, 53.4], ["DRAK_Cutlass_SCItem_Turret_Black", 100, 86.1]],
  DRAK_Cutlass_Blue: [["DRAK_Cutlass_Blue_Seat_Pilot", 100, 46.3], ["DRAK_Cutlass_Seat_CoPilot", 100, 53.2], ["DRAK_Cutlass_SCItem_Turret_Blue", 100, 86.2]],
  DRAK_Cutlass_Red: [["DRAK_Cutlass_Seat_Pilot", 100, 47.2], ["DRAK_Cutlass_Seat_CoPilot", 100, 54]],
  DRAK_Cutlass_Steel: [["DRAK_Cutlass_Seat_Pilot", 100, 46.3], ["DRAK_Cutlass_Seat_CoPilot", 100, 53.1], ["DRAK_Cutlass_SCItem_Turret_Black", 100, 85.2]],
  DRAK_Cutter: [["DRAK_Cutter_SCItem_Seat_Pilot", 100, 68.3]],
  DRAK_Cutter_Rambler: [["DRAK_Cutter_SCItem_Seat_Pilot", 100, 68.5]],
  DRAK_Cutter_Scout: [["DRAK_Cutter_SCItem_Seat_Pilot", 100, 68.9], ["DRAK_Cutter_Scout_Radar_Console", 111.5, 113.3]],
  DRAK_Dragonfly: [["DRAK_Dragonfly_SCItem_Seat_Pilot", 100, 115], ["DRAK_Dragonfly_SCItem_Seat_CoPilot", 100, 128.6]],
  DRAK_Dragonfly_Pink: [["DRAK_Dragonfly_SCItem_Seat_Pilot_Pink", 100, 115], ["DRAK_Dragonfly_SCItem_Seat_CoPilot", 100, 128.6]],
  DRAK_Dragonfly_Yellow: [["DRAK_Dragonfly_SCItem_Seat_Pilot_YellowJacket", 100, 115], ["DRAK_Dragonfly_SCItem_Seat_CoPilot", 100, 128.6]],
  DRAK_Golem: [["DRAK_Golem_SCItem_Seat_Pilot", 100, 47]],
  DRAK_Golem_OX: [["DRAK_Golem_OX_SCItem_Seat_Pilot", 100.1, 48.2]],
  DRAK_Herald: [["DRAK_Herald_SCItem_Seat_Pilot", 100, 58.8], ["DRAK_Herald_SCItem_Seat_Support", 97.6, 85.9]],
  DRAK_Ironclad: [["DRAK_Ironclad_SCItem_SeatDashboard_Pilot", 100.4, 105.1], ["DRAK_Ironclad_SCItem_SeatDashboard_Operations", 105.9, 105.1], ["DRAK_Command_Module_SCItem_Seat_Console_Turret", 103.1, 111.7], ["DRAK_Ironclad_MannedTurret_Bottom", 103.1, 116.4], ["DRAK_Command_Module_SCItem_Seat_Console", 91.7, 41.5], ["DRAK_Ironclad_MannedTurret_Nose", 114.6, 47.3], ["DRAK_Command_Module_SCItem_SeatDashboard_Pilot", 103.1, 92.8], ["DRAK_Command_Module_SCItem_SeatDashboard_CoPilot", 103.2, 95.2], ["DRAK_Command_Module_SCItem_Seat_Console", 103.1, 92.3]],
  DRAK_Ironclad_Assault: [["DRAK_Ironclad_SCItem_SeatDashboard_Pilot", 100.3, 105.2], ["DRAK_Ironclad_SCItem_SeatDashboard_Operations", 105.8, 105.2], ["DRAK_Command_Module_SCItem_Seat_Console_Turret", 103.1, 111.7], ["DRAK_Ironclad_MannedTurret_Bottom_Assault", 103.1, 116.4], ["DRAK_Ironclad_MannedTurret_Nose", 114.5, 47.3], ["DRAK_Command_Module_SCItem_SeatDashboard_Pilot", 103.1, 92.8], ["DRAK_Command_Module_SCItem_SeatDashboard_CoPilot", 103.1, 95.3], ["DRAK_Command_Module_SCItem_Seat_Console", 103.1, 92.3], ["DRAK_Ironclad_SCItem_SeatDashboard_Operations_Assault_Rear", 101.2, 108.3], ["DRAK_Ironclad_SCItem_SeatDashboard_Operations_Assault_Rear", 105, 108.3], ["DRAK_Ironclad_MannedTurret_Nose", 91.7, 47.3]],
  DRAK_Marauder: [["DRAK_Marauder_Seat_Pilot", 99.9, 51.6]],
  DRAK_Mule: [["DRAK_Mule_Seat_Driver", 99.9, 60]],
  DRAK_Pitbull: [["DRAK_Pitbull_SeatDashboard", 100, 67.2]],
  DRAK_Vulture: [["DRAK_Vulture_SCItem_Seat_Pilot", 100, 96.9]],
  ESPR_Prowler: [["ESPR_Prowler_Seat_Pilot"], ["ESPR_Prowler_Seat_CoPilot"]],
  ESPR_Prowler_Utility: [["ESPR_Prowler_Utility_Seat_Pilot", 99.9, 45], ["ESPR_Prowler_Utility_Seat_CoPilot", 99.9, 41.5]],
  ESPR_Talon: [["ESPR_Talon_Pilot_Seat", 99.9, 47]],
  GAMA_Hyun: [["GAMA_Hyun_Pilot_Seat", 100, 57.5]],
  GAMA_Railen: [["GAMA_Railen_SeatDash_Pilot", 96.4, 62.6], ["GAMA_Railen_SeatDash_CoPilot", 103.6, 62.6], ["GAMA_Railen_Seat_TractorLeft", 95.2, 67.4], ["GAMA_Railen_Seat_TractorRight", 104.8, 67.4], ["GAMA_Railen_Turret_Right", 142.8, 82.6], ["GAMA_Railen_Turret_Left", 57.2, 82.5]],
  GAMA_Syulen: [["GAMA_Syulen_Pilot_Seat", 100.9, 99.5]],
  GAMA_Tyilui: [["GAMA_Tyilui_SeatDash_Pilot", 96.9, 58.1], ["GAMA_Tyilui_SeatDash_CoPilot", 103.3, 58.1], ["GAMA_Tyilui_Seat_TurretLeft", 95.9, 62.4], ["GAMA_Tyilui_Seat_TurretRight", 104.4, 62.4], ["GAMA_Railen_Turret_Right", 137.9, 75.8], ["GAMA_Railen_Turret_Left", 62.5, 75.7]],
  GLSN_Basher: [["GLSN_Basher_Seat_Pilot", 100.1, 143.6]],
  GLSN_Shiv: [["GLSN_Shiv_Seat_Pilot", 99.9, 47.3], ["GLSN_Shiv_Seat_CoPilot", 99.9, 54.2]],
  GRIN_MDC: [["GRIN_MDC_SCItem_SeatDashboard_Pilot", 100.1, 67.7]],
  GRIN_MFC: [["GRIN_MXC_SCItem_SeatDashboard_Pilot", 100.1, 67.5]],
  GRIN_MTC: [["GRIN_MXC_SCItem_SeatDashboard_Pilot", 100.1, 68.9], ["GRIN_MTC_SCItem_SeatDashboard_Support", 114.4, 95.7]],
  GRIN_PTV: [["GRIN_PTV_SCItem_SeatDashboard_Pilot", 87.1, 110.7], ["GRIN_Greycat_SCItem_Seat_Passenger", 112.8, 110.7]],
  GRIN_ROC: [["GRIN_ROC_Seat_Driver", 100, 109.6]],
  GRIN_ROC_DS: [["GRIN_ROC_DS_Seat_Driver", 100, 99], ["GRIN_ROC_DS_Turret_Mining", 117, 69.5]],
  GRIN_STV: [["GRIN_STV_Seat_Driver", 88, 110.5], ["GRIN_STV_Seat_Passenger", 111.9, 110.5]],
  GRIN_UTV: [["GRIN_UTV_Seat_Driver", 89.3, 96.3], ["GRIN_UTV_Seat_Passenger", 110.6, 96.3]],
  KRIG_L21_Wolf: [["Krig_l21_wolf_Seat_Pilot", 100, 104.1]],
  KRIG_L22_AlphaWolf: [["Krig_l21_wolf_Seat_Pilot", 100, 103.5]],
  KRIG_P52_Merlin: [["KRIG_P52_Merlin_Seat_Pilot", 100, 135.5]],
  KRIG_P72_Archimedes: [["KRIG_P72_Archimedes_Seat_Pilot", 100, 133.5]],
  KRIG_S65_Stingray: [["KRIG_S65_Stingray_Seat_Pilot", 99.9, 54.3]],
  MISC_Fortune: [["MISC_Fortune_SCItem_Seat", 100, 48.7]],
  MISC_Freelancer: [["MISC_Freelancer_Base_SCItem_Seat_Pilot", 97, 45.3], ["MISC_Freelancer_Base_SCItem_Seat_CoPilot", 103, 45.3], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Left", 96.4, 52.6], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Right", 103.6, 52.6], ["MISC_Freelancer_Base_SCItem_Turret", 100, 142.8]],
  MISC_Freelancer_DUR: [["MISC_Freelancer_Base_SCItem_Seat_Pilot", 97, 47], ["MISC_Freelancer_Base_SCItem_Seat_CoPilot", 102.9, 47], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Left", 96.4, 54.1], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Right", 103.5, 54.1], ["MISC_Freelancer_Base_SCItem_Turret", 100, 143.1]],
  MISC_Freelancer_MAX: [["MISC_Freelancer_Base_SCItem_Seat_Pilot", 96.9, 45.7], ["MISC_Freelancer_Base_SCItem_Seat_CoPilot", 102.9, 45.7], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Left", 96.3, 52.9], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Right", 103.5, 52.9], ["MISC_Freelancer_Base_SCItem_Turret", 99.9, 142.7]],
  MISC_Freelancer_MIS: [["MISC_Freelancer_Base_SCItem_Seat_Pilot", 97.1, 46.8], ["MISC_Freelancer_Base_SCItem_Seat_CoPilot", 103, 46.8], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Left", 96.5, 53.9], ["MISC_Freelancer_Base_SCItem_Seat_Passenger_Right", 103.6, 53.9], ["MISC_Freelancer_Base_SCItem_Turret", 100.1, 143.1]],
  MISC_Fury: [["MISC_Fury_SCItem_SeatDashboard"]],
  MISC_Fury_LX: [["MISC_Fury_LX_SCItem_SeatDashboard"]],
  MISC_Fury_Miru: [["MISC_Fury_Blastshield_SCItem_SeatDashboard"]],
  MISC_Hull_A: [["MISC_Hull_A_Seat_Pilot", 100, 45.7]],
  MISC_Hull_B: [["MISC_Hull_B_Copilot_Seat", 102.5, 44.4], ["MISC_Hull_B_Pilot_Seat", 97.5, 44.4]],
  MISC_Hull_C: [["MISC_Hull_C_SCItem_Pilot_Seat", 98, 42.1], ["MISC_Hull_C_SCItem_Copilot_Seat", 102, 42.1], ["MISC_Hull_C_SCItem_Seat_Captain", 100, 46.6], ["MISC_Hull_C_SCItem_Tractor_Seat", 100, 53.5], ["MISC_Hull_C_Engineer_Console", 96.9, 143.7]],
  MISC_Prospector: [["MISC_Prospector_SCItem_Seat", 99.9, 49.1]],
  MISC_Raptor: [["MISC_Raptor_Seat_Driver", 99.7, 71.5]],
  MISC_Raptor_Cargo: [["MISC_Raptor_Seat_Driver", 95.9, 70]],
  MISC_Razor: [["MISC_Razor_Seat_Pilot", 100, 99.3]],
  MISC_Reliant: [["MISC_Reliant_SCItem_Seat_Pilot"], ["MISC_Reliant_SCItem_Seat_CoPilot"]],
  MISC_Reliant_Mako: [["MISC_Reliant_SCItem_Seat_Pilot"], ["MISC_Reliant_SCItem_Seat_CoPilot"], ["MISC_Reliant_Mako_Seat_Station_Rear"]],
  MISC_Reliant_Sen: [["MISC_Reliant_SCItem_Seat_Pilot"], ["MISC_Reliant_SCItem_Seat_CoPilot"], ["MISC_Reliant_Sen_Seat_Station_Rear"]],
  MISC_Starfarer: [["MISC_Starfarer_SCItem_Seat_Pilot", 98.7, 43.4], ["MISC_Starfarer_SCItem_Seat_CoPilot", 101.3, 43.4], ["MISC_Starfarer_SCItem_Seat_Captain", 100, 47], ["MISC_Starfarer_SCItem_Seat_Sup_Right", 102, 51], ["MISC_Starfarer_SCItem_Turret_Large", 100, 74.1], ["MISC_Starfarer_SCItem_Turret_Small", 89.6, 151.8], ["MISC_Starfarer_SCItem_Turret_Small_Right", 110.4, 151.8]],
  MISC_Starfarer_Gemini: [["MISC_Starfarer_Gemini_SCItem_Seat_Pilot", 98.8, 43.3], ["MISC_Starfarer_Gemini_SCItem_Seat_CoPilot", 101.3, 43.3], ["MISC_Starfarer_SCItem_Seat_Captain", 100.1, 46.9], ["MISC_Starfarer_SCItem_Seat_Sup_Right", 102, 50.9], ["MISC_Starfarer_Gemini_SCItem_Turret_Large", 100.1, 74], ["MISC_Starfarer_Gemini_SCItem_Turret_Small", 89.6, 151.8], ["MISC_Starfarer_Gemini_SCItem_Turret_Small_Right", 110.5, 151.8]],
  MISC_Starlancer_Max: [["MISC_Starlancer_Pilot_Seat", 98.3, 42.7], ["MISC_Starlancer_Copilot_Seat", 101.6, 42.7], ["MISC_Starlancer_Support_Seat", 96.3, 55.9], ["MISC_Starlancer_Support_Seat", 103.7, 55.9]],
  MISC_Starlancer_TAC: [["MISC_Starlancer_Pilot_Seat", 98.3, 43], ["MISC_Starlancer_Copilot_Seat_TAC", 101.7, 43], ["MISC_Starlancer_Support_Seat", 96.3, 56.2], ["MISC_Starlancer_Support_Seat", 103.7, 56.2], ["MISC_Starlancer_TAC_Side_Turret_Left", 97, 88.5], ["MISC_Starlancer_TAC_Side_Turret", 103, 88.5]],
  MISC_Starlite: [["MISC_Starlite_SCItem_SeatDashboard", 100, 47]],
  MRAI_Guardian: [["MRAI_Guardian_SeatDashboard", 100, 83.3]],
  MRAI_Guardian_MX: [["MRAI_Guardian_MX_SeatDashboard", 100, 81.2]],
  MRAI_Guardian_QI: [["MRAI_Guardian_QI_SeatDashboard", 100, 82.8]],
  MRAI_Pulse: [["MRAI_Pulse_Seat_Pilot", 100, 114.9]],
  MRAI_Pulse_LX: [["MRAI_Pulse_Seat_Pilot", 100, 112.6]],
  ORIG_100i: [["ORIG_100i_SCItem_Seat_Pilot", 100, 79.7]],
  ORIG_300i: [["ORIG_300i_SCItem_Seat_Pilot", 100, 64.7]],
  ORIG_315p: [["ORIG_315p_SCItem_Seat_Pilot", 100, 59]],
  ORIG_325a: [["ORIG_300i_SCItem_Seat_Pilot", 100, 69.2]],
  ORIG_350r: [["ORIG_350r_SCItem_Seat_Pilot", 100, 64.7]],
  ORIG_400i: [["ORIG_400i_Seat_Bridge_Right", 103.6, 97.6], ["ORIG_400i_Seat_Pilot", 100, 94.1], ["ORIG_400i_Seat_Bridge_Left", 96.4, 97.6], ["ORIG_400i_SCItem_Seat_Captain", 91.8, 121.2]],
  ORIG_600i: [["ORIG_600i_Seat_Pilot", 100, 45.5], ["ORIG_600i_Seat_Bridge_Left", 98.1, 41.2], ["ORIG_600i_Seat_Bridge_Right", 101.9, 41.2], ["ORIG_600i_Seat_Expl_Module_Left", 97.9, 82.3], ["ORIG_600i_Seat_Expl_Module_Right", 102.1, 82.3]],
  ORIG_600i_Touring: [["ORIG_600i_Seat_Pilot", 100, 45.5], ["ORIG_600i_Seat_Bridge_Left", 98.1, 41.2], ["ORIG_600i_Seat_Bridge_Right", 101.9, 41.2]],
  ORIG_85X: [["ORIG_85X_SCItem_Seat_Pilot", 93.3, 73.2], ["ORIG_85X_SCItem_Seat_Copilot", 106.6, 73.2]],
  ORIG_890Jump: [["ORIG_890J_Seat_Pilot", 100, 108.6], ["ORIG_890J_Seat_Bridge_Left", 98.8, 107.7], ["ORIG_890J_Seat_Bridge_Right", 101.1, 107.7], ["ORIG_890J_Seat_BattleBridge_Left", 100.7, 123.9], ["ORIG_890J_Seat_BattleBridge_Right", 102.5, 123.9], ["ORIG_890J_Seat_BattleBridge_Middle", 101.6, 127.4], ["ORIG_890J_SCItem_Turret_Upper", 100, 57.2], ["ORIG_890J_SCItem_Turret_Lower", 100, 93.8]],
  ORIG_X1: [["ORIG_X1_SCItem_Seat_Pilot", 100, 105.6]],
  ORIG_X1_Force: [["ORIG_X1_SCItem_Seat_Pilot", 100, 106.1]],
  ORIG_X1_Velocity: [["ORIG_X1_SCItem_Seat_Pilot", 100, 102.6]],
  ORIG_m50: [["ORIG_m50_Seat_Pilot", 100, 85.8]],
  ORIG_m60: [["ORIG_m60_Seat_Pilot", 100.1, 91]],
  ORIG_m80: [["Orig_m80_Seat_Pilot", 99.9, 67.1]],
  RSI_Apollo_Medivac: [["RSI_Apollo_SCItem_SeatDashboard_Pilot", 97.1, 46.4], ["RSI_Apollo_SCItem_SeatDashboard_Co_Pilot", 102.8, 46.4]],
  RSI_Apollo_Triage: [["RSI_Apollo_SCItem_SeatDashboard_Pilot", 97.1, 46.3], ["RSI_Apollo_SCItem_SeatDashboard_Co_Pilot", 102.8, 46.3]],
  RSI_Aurora_GS_CL: [["RSI_Aurora_SCItem_Seat_Pilot", 100, 53.4]],
  RSI_Aurora_GS_ES: [["RSI_Aurora_SCItem_Seat_Pilot", 100, 53.3]],
  RSI_Aurora_GS_LN: [["RSI_Aurora_SCItem_Seat_Pilot", 100, 53.2]],
  RSI_Aurora_GS_LX: [["RSI_Aurora_LX_SCItem_Seat_Pilot", 100, 53.4]],
  RSI_Aurora_GS_SE: [["RSI_Aurora_SE_Seat_Pilot", 100, 53.2]],
  RSI_Aurora_Mk2: [["RSI_Aurora_Mk2_SeatDashboard_Pilot", 100, 61.8]],
  RSI_Constellation_Andromeda_GS: [["RSI_Constellation_GS_Pilot_SCItem_SeatDashboard", 100, 49.2], ["RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard", 96.1, 48.6], ["RSI_Constellation_GS_Copilot_Right_SCItem_SeatDashboard", 104, 48.6], ["RSI_Constellation_GS_SCItem_Turret_Upper", 100, 55.9], ["RSI_Constellation_GS_SCItem_Turret_Lower", 100, 56]],
  RSI_Constellation_Aquila_GS: [["RSI_Constellation_GS_Pilot_SCItem_SeatDashboard", 100, 48.2], ["RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard", 96, 47.5], ["RSI_Constellation_GS_Copilot_Right_SCItem_SeatDashboard", 104, 47.5], ["RSI_Constellation_Aquila_GS_SCItem_Turret_Radar", 100, 54.9], ["RSI_Constellation_GS_SCItem_Turret_Lower", 100, 55]],
  RSI_Constellation_Mk5_Centaurus: [["RSI_Constellation_Mk5_Pilot_SeatDashboard", 98, 39.7], ["RSI_Constellation_Mk5_CoPilot_SeatDashboard", 101.9, 39.7], ["RSI_Constellation_Mk5_Gunner_SeatDashboard", 95.6, 49], ["RSI_Constellation_Mk5_Gunner_Right_SeatDashboard", 104.4, 49], ["RSI_Skylark_SeatDashboard_Pilot", 100, 103.4]],
  RSI_Constellation_Phoenix_GS: [["RSI_Constellation_GS_Phoenix_Pilot_SCItem_SeatDashboard", 100, 48.3], ["RSI_Constellation_GS_Phoenix_Copilot_Left_SCItem_SeatDashboard", 96.4, 47.7], ["RSI_Constellation_GS_Phoenix_Copilot_Right_SCItem_SeatDashboard", 103.6, 47.7], ["RSI_Constellation_Phoenix_GS_Turret_Upper", 100, 54.4], ["RSI_Constellation_Phoenix_GS_Turret_Lower", 100, 54.4]],
  RSI_Constellation_Taurus_GS: [["RSI_Constellation_GS_Pilot_SCItem_SeatDashboard", 100, 48], ["RSI_Constellation_GS_Copilot_Left_SCItem_SeatDashboard", 96.5, 47.4], ["RSI_Constellation_GS_Copilot_Right_SCItem_SeatDashboard", 103.5, 47.4], ["RSI_Constellation_GS_SCItem_Turret_Upper", 100, 53.9], ["RSI_Constellation_Taurus_GS_Turret_Lower", 100, 54]],
  RSI_Galaxy: [["RSI_Galaxy_Pilot_SeatDashboard", 100, 76.6], ["RSI_Galaxy_CoPilot_SeatDashboard", 102, 77.6], ["RSI_Galaxy_Captain_SeatDashboard", 100, 82.6], ["RSI_Galaxy_Gunner_Front_SeatDashboard", 92.3, 60], ["RSI_Galaxy_Gunner_Front_SeatDashboard_Right", 107.7, 60], ["RSI_Galaxy_Gunner_SeatDashboard", 98, 77.6]],
  RSI_Hermes: [["RSI_Hermes_SeatDashboard_Pilot", 97.2, 46.1], ["RSI_Hermes_SeatDashboard_CoPilot", 102.8, 46.1], ["RSI_Hermes_Tractor_Station", 108.6, 126.8]],
  RSI_Lynx: [["RSI_Lynx_SCItem_SeatDashboard_Gunner", 111.2, 66.2], ["RSI_Lynx_SCItem_SeatDashboard_Pilot", 88.5, 66.2]],
  RSI_Mantis: [["RSI_Mantis_Seat_Pilot", 100, 59.8]],
  RSI_Meteor: [["RSI_Meteor_SCItem_SeatDashboard_Pilot", 100, 60.4]],
  RSI_Perseus: [["RSI_Perseus_Pilot_SeatDashboard", 100, 101.9], ["RSI_Perseus_CoPilot_SeatDashboard", 102.3, 105.5], ["RSI_Perseus_Gunner_SeatDashboard", 97.7, 105.5], ["RSI_Perseus_MannedTurret_Top", 100, 67.5], ["RSI_Perseus_MannedTurret_Bottom", 100, 127.7], ["RSI_Perseus_Torpedo_Console", 103.2, 82.5]],
  RSI_Polaris: [["RSI_Polaris_Pilot_SCItem_SeatDashboard", 98.7, 41.3], ["RSI_Polaris_Seat_Captain", 100, 43.9], ["RSI_Polaris_Torpedo_Console", 102.3, 63.7], ["RSI_Polaris_Seat_Bridge_MissileOnly", 97.5, 46.8], ["RSI_Polaris_Seat_Bridge", 102.4, 46.8], ["RSI_Polaris_Turret_Side_Left", 82.6, 106.3], ["RSI_Polaris_Turret_Side_Right", 117.3, 106.3], ["RSI_Polaris_Turret_Top_Left", 93.6, 80.2], ["RSI_Polaris_Turret_Top_Right", 106.3, 80.2], ["RSI_Polaris_Turret_Front", 100, 51.8], ["RSI_Polaris_CoPilot_SCItem_SeatDashboard", 101.2, 41.3], ["RSI_Polaris_Tractor_Console", 107.9, 103.2]],
  RSI_Salvation: [["RSI_Salvation_SCItem_SeatDashboard", 100, 101.4]],
  RSI_Scorpius: [["RSI_Scorpius_SCItem_Seat_Gunner", 97.9, 73.8], ["RSI_Scorpius_SCItem_Seat_Pilot", 97.9, 70.2]],
  RSI_Scorpius_Antares: [["RSI_Scorpius_Antares_SCItem_Seat_CoPilot", 97.9, 73.8], ["RSI_Scorpius_SCItem_Seat_Pilot", 97.9, 70.2]],
  RSI_Ursa_Medivac: [["RSI_Ursa_Rover_SCItem_Seat_CoPilot", 111.5, 65.6], ["RSI_Ursa_Rover_SCItem_Seat_Pilot", 88.5, 65.6]],
  RSI_Ursa_Rover: [["RSI_Ursa_Rover_SCItem_Seat_CoPilot", 111.5, 65.6], ["RSI_Ursa_Rover_SCItem_Seat_Pilot", 88.4, 65.6]],
  RSI_Zeus_CL: [["RSI_Zeus_SCItem_SeatDashboard_Pilot", 100, 51.1], ["RSI_Zeus_SCItem_SeatDashboard_CoPilot", 102.7, 55.5], ["RSI_Zeus_SCItem_SeatDashboard_Gunner", 97.2, 55.5]],
  TMBL_Cyclone: [["TMBL_Cyclone_SCItem_Seat_Driver", 89, 89.3], ["TMBL_Cyclone_SCItem_Seat_Passenger", 110.9, 89.3]],
  TMBL_Cyclone_AA: [["TMBL_Cyclone_SCItem_Seat_Driver_AA", 89, 89.2], ["TMBL_Cyclone_SCItem_Seat_Passenger", 110.9, 89.2]],
  TMBL_Cyclone_MT: [["TMBL_Cyclone_SCItem_Seat_Driver", 89, 89.2], ["TMBL_Cyclone_SCItem_Seat_Passenger", 110.9, 89.2], ["TMBL_Cyclone_Module_MT", 100, 118.6]],
  TMBL_Cyclone_RC: [["TMBL_Cyclone_SCItem_Seat_Driver", 89, 89.2], ["TMBL_Cyclone_SCItem_Seat_Passenger", 110.9, 89.2]],
  TMBL_Cyclone_TR: [["TMBL_Cyclone_SCItem_Seat_Driver", 89, 89.2], ["TMBL_Cyclone_SCItem_Seat_Passenger", 110.9, 89.2], ["TMBL_Cyclone_Module_Turret", 100, 118.6]],
  TMBL_Nova: [["TMBL_Nova_SCItem_Seat_Driver", 93.6, 82.1], ["TMBL_Nova_SCItem_Seat_Gunner", 106.8, 105.2], ["TMBL_Nova_SCItem_Seat_CoDriver", 106.4, 82.1]],
  TMBL_Storm: [["TMBL_Storm_SCItem_Seat_Pilot", 100, 75.9]],
  TMBL_Storm_AA: [["TMBL_Storm_AA_SCItem_Seat_Pilot", 100, 75.9]],
  VNCL_Blade: [["VNCL_Blade_SCItem_Seat_Pilot", 100, 111.3]],
  VNCL_Glaive: [["VNCL_Scythe_SCItem_Seat_Pilot", 100, 98.7]],
  VNCL_Mauler: [["VNCL_Mauler_Pilot_Seat", 100, 108.2], ["VNCL_Mauler_Gunner_Seat", 99.5, 111.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 111.3], ["VNCL_Mauler_Gunner_Seat", 99.5, 108.2], ["VNCL_Mauler_Gunner_Seat", 100.5, 109.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 108.2], ["VNCL_Mauler_Gunner_Seat", 99.5, 108.2], ["VNCL_Mauler_Gunner_Seat", 100.5, 108.2], ["VNCL_Mauler_Gunner_Seat", 101.3, 108.2], ["VNCL_Mauler_Gunner_Seat", 99.5, 109.3], ["VNCL_Mauler_Gunner_Seat", 99.5, 110.3], ["VNCL_Mauler_Gunner_Seat", 99.5, 110.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 110.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 110.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 111.3], ["VNCL_Mauler_Gunner_Seat", 99.5, 109.3], ["VNCL_Mauler_Gunner_Seat", 100.5, 109.3], ["VNCL_Mauler_Gunner_Seat", 98.2, 111.3], ["VNCL_Mauler_Gunner_Seat", 99.5, 111.3]],
  VNCL_Scythe: [["VNCL_Scythe_SCItem_Seat_Pilot"]],
  VNCL_Stinger: [["VNCL_Stinger_SCItem_Seat_Pilot", 100.1, 52.7]],
  XIAN_Nox: [["XIAN_Nox_SCItem_Seat_Pilot", 99.5, 94]],
  XIAN_Nox_Kue: [["XIAN_Nox_SCItem_Seat_Pilot"]],
  XIAN_Scout: [["XIAN_Scout_SCItem_Seat_Pilot", 99.2, 86.2]],
  XNAA_SanTokYai: [["XNAA_SanTokYai_Seat_Pilot", 100, 58.6]]
}, same: {
  AEGS_Avenger_Titan: "AEGS_Avenger_Stalker",
  AEGS_Avenger_Warlock: "AEGS_Avenger_Titan_Renegade",
  AEGS_Gladius_PIR: "AEGS_Gladius",
  ANVL_C8_Pisces: "ANVL_C8X_Pisces_Expedition",
  ANVL_Hornet_F7CS: "ANVL_Hornet_F7C",
  ANVL_Hornet_F7C_Mk2: "ANVL_Hornet_F7CS_Mk2",
  ANVL_Hornet_F7C_Wildfire: "ANVL_Hornet_F7C",
  ANVL_Lightning_F8C_Exec: "ANVL_Lightning_F8C",
  ANVL_Spartan: "ANVL_Auxilia",
  CNOU_Mustang_Beta: "CNOU_Mustang_Alpha",
  CNOU_Mustang_Omega: "CNOU_Mustang_Gamma",
  ESPR_Talon_Shrike: "ESPR_Talon",
  MISC_Razor_EX: "MISC_Razor",
  MISC_Razor_LX: "MISC_Razor",
  MISC_Reliant_Tana: "MISC_Reliant",
  ORIG_125a: "ORIG_100i",
  ORIG_135c: "ORIG_100i",
  ORIG_600i_Executive_Edition: "ORIG_600i",
  RSI_Aurora_GS_MR: "RSI_Aurora_GS_CL",
  RSI_Ursa_Rover_Emerald: "RSI_Ursa_Rover",
  RSI_Zeus_ES: "RSI_Zeus_CL",
  TMBL_Cyclone_RN: "TMBL_Cyclone_RC"
} };

// shared/telemetry/seats.ts
var DATA = ship_seats_default;
var LIST = new Map([...Object.entries(DATA.ships), ...Object.entries(DATA.same).map(([c, as]) => [c, DATA.ships[as]])].map(([c, l]) => [c.toLowerCase(), l]));

// shared/telemetry/live-model.ts
var DOWN_STATE_MS = 15 * 6e4;
var ANNUNCIATORS = ["pwr", "wpn", "thr", "shld", "cool", "qdrv", "radr", "prox", "hit", "misl"];
var TOGGLES = {
  took_off: { group: "pad", gapMs: 3e4, tag: "Pad", text: (v) => `Took off and landed \xB7 now ${v.type === "landed" ? "landed" : "flying"}` },
  landed: { group: "pad", gapMs: 3e4, tag: "Pad", text: (v) => `Took off and landed \xB7 now ${v.type === "landed" ? "landed" : "flying"}` },
  local_armistice: { group: "armistice", gapMs: 5 * 6e4, tag: "Armistice", text: (v) => `In and out of an armistice zone \xB7 now ${/^Entered/i.test(v.text) ? "inside" : "outside"}` }
};

// shared/display/clean.ts
var obj = (v) => v && typeof v === "object" && !Array.isArray(v) ? v : {};
var list = (v, max) => Array.isArray(v) ? v.slice(0, max).map(obj) : [];
var number = (v) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : void 0;
};
var flag = (v) => v === true || v === "true" ? true : v === false || v === "false" ? false : void 0;
var text = (v, max = 96) => typeof v === "string" ? v.replace(/_\d{5,}/g, "_00000").replace(/\d{9,}/g, "").slice(0, max) : void 0;
var time = (v) => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v)) ? v : void 0;
function pick(raw, shape) {
  const from = obj(raw);
  const out = {};
  for (const [name2, read] of Object.entries(shape)) {
    if (from[name2] === void 0 || from[name2] === null) continue;
    const v = read(from[name2]);
    if (v !== void 0) out[name2] = v;
  }
  return out;
}
var part = (shape) => (v) => pick(v, shape);
var same = (names, read) => Object.fromEntries(names.map((n) => [n, read]));
var switches = (v) => pick(v, same(Object.keys(obj(v)).filter((k) => /^[a-z_]{1,32}$/.test(k)).slice(0, 24), flag));
var assists = (v) => pick(v, same(Object.keys(obj(v)).filter((k) => /^ifcs_[a-z_]{1,32}$/.test(k)).slice(0, 24), (x) => typeof x === "object" ? pick(x, { active: flag, enabled: flag }) : void 0));
var gauge = part({ current: number, max: number });
var INSTRUMENTS = {
  ...same(["speed", "radar_altitude", "altitude", "heading", "vertical_speed_indicator", "atmospheric_density", "hydrogen_fuel", "quantum_fuel"], number),
  g_meter: gauge,
  boost: part({ reserves: number, engaged: flag })
};
var VEHICLE = {
  class_name: text,
  manufacturer: text,
  type: text,
  vehicle_type: text,
  health: number,
  lights_enabled: flag,
  master_mode: part({ mode: text, spooled: flag }),
  flight: part({ state: part({ gear: text, vtol: text, is_landed: flag }), instruments: part(INSTRUMENTS), settings: assists }),
  annunciators: part(same(ANNUNCIATORS, text)),
  doors: part({ open_state: text, lock_state: text }),
  power: switches,
  shields: part({ level: number, faces: (v) => Array.isArray(v) ? v.slice(0, 8).map((f) => number(f) ?? 0) : void 0 })
};
var WEAPONS = {
  preset_name: text,
  settings: part({ gimbals_locked: flag }),
  weapons: (v) => list(v, 64).map((w) => pick(w, { name: text, ready_to_fire: flag, is_powered: flag })),
  countermeasures: (v) => list(v, 16).map((c) => pick(c, { type: text, amount: number }))
};
var ACTOR = {
  state: part({ locomotion: text, seat_name: text, crew_role: text }),
  vitals: part({ ...same(["health", "oxygen", "hunger", "thirst"], gauge), ...same(["heart_rate", "gravity", "pressure", "intoxication_level"], number), body_temperature: part({ current: number }) }),
  environment: part({ external_temperature: number, breathable_atmosphere: flag, ambient_radiation_rate: number })
};
function cleanVehicle(raw, key2) {
  const v = pick(raw, VEHICLE);
  const name2 = obj(raw).name;
  const id = typeof name2 === "string" ? /_(\d{5,})$/.exec(name2) : null;
  const plain = text(name2);
  if (plain) v.name = id ? `${text(name2.slice(0, id.index))}_${key2.entity(id[1])}` : plain;
  return v;
}
function cleanSnapshot(raw, key2) {
  const s = obj(raw);
  const out = {};
  if (s.actor) out.actor = pick(s.actor, ACTOR);
  if (s.vehicle) out.vehicle = { state: cleanVehicle(obj(s.vehicle).state, key2) };
  if (s.weapons) out.weapons = pick(s.weapons, WEAPONS);
  return out;
}
function cleanPlace(raw) {
  const p = obj(raw);
  if (typeof p.id !== "string" && typeof p.name !== "string") return null;
  const hit = resolvePlace(p.id) ?? resolvePlace(p.name);
  return { id: hit?.place.id ?? "", name: text(p.name) ?? "", ...hit?.match === "area" ? { near: true } : {} };
}
var KINDS = /^[a-z][a-z0-9_]{0,39}$/;
function cleanEvents(raw, key2, own = false) {
  const out = [];
  for (const e of list(raw, 200)) {
    const at = time(e.at);
    if (typeof e.type !== "string" || !KINDS.test(e.type) || !at || e.type === "balance_changed" || e.type.startsWith("log_")) continue;
    if (/\baUEC\b/i.test(String(e.summary ?? ""))) continue;
    if (!own && typeof e.userId !== "string") continue;
    out.push({
      id: key2.person(`event ${String(e.id)}`),
      type: e.type,
      at,
      severity: e.severity === "alert" || e.severity === "warn" ? e.severity : "info",
      summary: text(e.summary, 200) ?? "",
      data: pick(e.data, { to: text, tag: text }),
      ...own ? {} : { userId: key2.person(e.userId) }
    });
  }
  return out;
}
var words = (v, max = 96) => text(v, max) ?? "";
var TAG = /^[A-Za-z0-9_-]{1,32}$/;
var name = (v, or) => (typeof v === "string" ? v.slice(0, 64) : "") || or;
var cleanOrgs = (body) => ({
  orgs: list(obj(body).orgs, 50).filter((o) => TAG.test(String(o.tag))).map((o) => ({ tag: o.tag, name: name(o.name, o.tag), isMain: o.isMain === true }))
});
function cleanOrg(body, key2) {
  const b = obj(body);
  const roster = obj(b.roster);
  const layout = b.layout ? obj(b.layout) : null;
  const person = (v) => typeof v === "string" ? key2.person(v) : null;
  const ship = (v) => typeof v === "string" && v ? key2.person(`ship ${v}`) : null;
  return {
    roster: {
      members: list(roster.members, 500).filter((m) => typeof m.userId === "string").map((m) => ({
        ...pick(m, { status: text, health: number, o2: number, crewRole: text }),
        userId: person(m.userId),
        name: name(m.name, "Member"),
        shipKey: ship(m.shipKey)
      })),
      ships: list(roster.ships, 200).filter((s) => typeof s.key === "string").map((s) => ({
        className: text(s.className) ?? "",
        name: "",
        hull: number(s.hull) ?? null,
        shields: number(s.shields) ?? null,
        key: ship(s.key),
        faces: Array.isArray(s.faces) ? s.faces.slice(0, 8).map((f) => number(f) ?? 0) : []
      }))
    },
    layout: layout && {
      entries: list(layout.entries, 500).flatMap((e) => e.kind === "member" && typeof e.userId === "string" ? [{ kind: "member", userId: person(e.userId) }] : e.kind === "ship" && typeof e.shipClass === "string" ? [{ kind: "ship", shipClass: text(e.shipClass), expanded: e.expanded === true }] : []),
      shipsExpandedByDefault: layout.shipsExpandedByDefault !== false
    },
    selfId: person(b.selfId)
  };
}
function cleanPosition(raw) {
  const p = obj(raw);
  const place = cleanPlace(p.place);
  const t = obj(p.trip);
  return {
    source: p.source === "telemetry" ? "telemetry" : "",
    place,
    placeApprox: p.placeApprox === true || !!place?.near,
    seenAt: time(p.seenAt),
    placeAt: time(p.placeAt),
    ...p.trip ? { trip: { ...pick(t, { phase: text, picked: flag, joined: flag, totalM: number, remainingM: number, etaSeconds: number, updatedAt: time }), from: cleanPlace(t.from), to: cleanPlace(t.to) } } : {}
  };
}
function cleanBoard(body, key2, party = false) {
  const b = obj(body);
  return {
    players: list(b.players, 200).filter((p) => typeof p.userId === "string").map((p) => ({
      userId: key2.person(p.userId),
      username: name(p.username, "Member"),
      clientId: "",
      capturedAt: time(p.capturedAt) ?? "",
      receivedAt: time(p.receivedAt) ?? "",
      fps: number(p.fps) ?? 0,
      channel: words(p.channel, 12),
      snapshot: cleanSnapshot(p.snapshot, key2),
      ...party ? { you: p.you === true, position: cleanPosition(p.position) } : {}
    })),
    ...party ? {} : { timeline: cleanEvents(b.timeline, key2), alerts: cleanEvents(b.alerts, key2) }
  };
}
var cleanCams = (body, key2) => ({
  frames: list(obj(body).frames, 100).filter((f) => typeof f.userId === "string" && time(f.at)).map((f) => ({ userId: key2.person(f.userId), username: name(f.username, "Member"), at: f.at, ageMs: number(f.ageMs) ?? 0 }))
});

// electron/modules/telemetry/page-party-board.ts
var PARTY_BOARD = "/telemetry/board/party";

// electron/modules/display/answers.ts
var KEEP_MS = { orgs: 6e4, "cams-on": 6e4, org: 5e3, board: 4500, party: 4500, cams: 1e4, cam: 1e4 };
var REFUSED_MS = 5e3;
var BACKOFF_MS = 6e4;
var STILL_MAX = 96 * 1024;
var KEPT = 64;
var DisplayAnswers = class {
  #d;
  #now;
  #kept = /* @__PURE__ */ new Map();
  /** Whose still a key means, from the last lists of cams: only those can be asked for. */
  #cams = /* @__PURE__ */ new Map();
  #round = 0;
  constructor(d) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
  }
  /** Another account, or signed out: nothing of the old one is kept. */
  forget() {
    this.#round++;
    this.#kept.clear();
    this.#cams.clear();
  }
  async ask(what, tag, who) {
    if (!this.#d.isSignedIn()) return { status: 401 };
    const at = this.#now();
    const id = `${what} ${tag.toUpperCase()} ${who}`;
    const had = this.#kept.get(id);
    if (had && had.until > at) return had.answer;
    const round = this.#round;
    const entry = { until: at + KEEP_MS[what], answer: this.#read(what, tag, who) };
    this.#kept.delete(id);
    this.#kept.set(id, entry);
    for (const [k, v] of this.#kept) if (v.until <= at || this.#kept.size > KEPT) this.#kept.delete(k);
    const answer = await entry.answer;
    if (round !== this.#round) return { status: 401 };
    if (answer.status !== 200) entry.until = this.#now() + (answer.status === 429 ? BACKOFF_MS : REFUSED_MS);
    return answer;
  }
  async #read(what, tag, who) {
    const { key: key2 } = this.#d;
    const org = encodeURIComponent(tag);
    try {
      if (what === "cam") {
        const cam = this.#cams.get(who);
        if (!cam) return { status: 404 };
        const r2 = await this.#d.getBytes(`/telemetry/bodycam/org/${encodeURIComponent(cam.tag)}/${encodeURIComponent(cam.userId)}/frame`);
        if (r2?.status !== 200) return { status: r2?.status ?? 0 };
        const b = r2.bytes;
        return b && b.length <= STILL_MAX && b[0] === 255 && b[1] === 216 ? { status: 200, bytes: b } : { status: 415 };
      }
      if ((what === "org" || what === "board" || what === "cams") && !tag) return { status: 400 };
      const path2 = { orgs: "/overlay/my-orgs", "cams-on": "/telemetry/bodycam/status", org: `/overlay/org/${org}`, board: `/telemetry/board/org/${org}`, party: PARTY_BOARD, cams: `/telemetry/bodycam/org/${org}` }[what];
      const round = this.#round;
      const r = await this.#d.get(path2);
      if (r?.status !== 200) return { status: r?.status ?? 0 };
      if (what === "cams" && round === this.#round) this.#note(tag, r.body);
      const body = {
        orgs: () => cleanOrgs(r.body),
        "cams-on": () => ({ enabled: r.body?.enabled === true }),
        org: () => cleanOrg(r.body, key2),
        board: () => cleanBoard(r.body, key2),
        party: () => cleanBoard(r.body, key2, true),
        cams: () => cleanCams(r.body, key2)
      }[what]();
      return { status: 200, body };
    } catch {
      return { status: 502 };
    }
  }
  #note(tag, body) {
    for (const [k, v] of this.#cams) if (v.tag === tag) this.#cams.delete(k);
    for (const f of Array.isArray(body?.frames) ? body.frames.slice(0, 100) : []) if (typeof f?.userId === "string") this.#cams.set(this.#d.key.person(f.userId), { tag, userId: f.userId });
  }
};

// electron/modules/display/keys.ts
import { createHmac, randomBytes } from "node:crypto";
function sessionKeys(secret = randomBytes(32)) {
  const digest = (kind, id) => BigInt(`0x${createHmac("sha256", secret).update(`${kind} ${id}`).digest("hex").slice(0, 24)}`);
  return {
    person: (id) => `p${digest("person", id).toString(36).padStart(16, "0").slice(-16)}`,
    entity: (id) => (digest("entity", id) % 1000000000000n).toString().padStart(12, "1")
  };
}

// electron/modules/display/link.ts
import { randomInt } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

// shared/display/protocol.ts
var DISPLAY_PORT = 28460;
var DISPLAY_PATH = "/v1";
var ASKS = ["orgs", "org", "board", "party", "cams-on", "cams", "cam"];
function readMessage(text2) {
  let m;
  try {
    m = JSON.parse(text2);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) return null;
  const word = (v, re) => v === void 0 ? "" : typeof v === "string" && re.test(v) ? v : null;
  if (m.t === "hello") {
    const key2 = word(m.key, /^[A-Za-z0-9_-]{43}$/);
    const name2 = word(m.name, /^[A-Za-z0-9 ]{0,24}$/);
    return key2 === null || name2 === null ? null : { t: "hello", key: key2, name: name2 };
  }
  if (m.t === "show") return typeof m.on === "boolean" ? { t: "show", on: m.on } : null;
  if (m.t === "ask") {
    const tag = word(m.tag, /^[A-Za-z0-9_-]{1,32}$/);
    const who = word(m.who, /^p[a-z0-9]{16}$/);
    if (tag === null || who === null || !Number.isInteger(m.id) || m.id < 0 || m.id > 4294967295 || !ASKS.includes(m.what)) return null;
    return { t: "ask", id: m.id, what: m.what, tag, who };
  }
  return null;
}

// electron/modules/display/link.ts
var MAX_WAITING = 6;
var MAX_LINKS = 24;
var HELLO_MS = 5e3;
var PAIR_MS = 5 * 6e4;
var MESSAGES_PER_10S = 60;
var BEHIND_BYTES = 256 * 1024;
var BEAT_MS = 2e4;
var ORIGINS = /* @__PURE__ */ new Set([void 0, "null", "file://"]);
function mayConnect(req, port) {
  const { host, origin } = req.headers;
  return req.url === DISPLAY_PATH && [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`].includes(String(host).toLowerCase()) && ORIGINS.has(origin);
}
var DisplayLink = class {
  #d;
  #on = false;
  #servers = [];
  #wss = null;
  #links = /* @__PURE__ */ new Set();
  #next = 1;
  #pairUntil = null;
  #beat = null;
  #problem = "";
  #opening = Promise.resolve();
  #following = false;
  constructor(d) {
    this.#d = d;
  }
  get port() {
    return this.#d.port ?? DISPLAY_PORT;
  }
  get listening() {
    return this.#servers.length > 0;
  }
  setOn(on) {
    this.#on = on;
    if (!on) this.#endPairing();
    return this.#sync();
  }
  stop() {
    return this.setOn(false);
  }
  state() {
    const links = [...this.#links];
    return {
      on: this.#on,
      problem: this.#problem,
      pairing: !!this.#pairUntil,
      waiting: links.filter((l) => l.code).map(({ id, name: name2, code }) => ({ id, name: name2, code })),
      displays: this.#d.store.list.map(({ id, name: name2, addedAt }) => ({ id, name: name2, addedAt, connected: links.some((l) => l.display === id) }))
    };
  }
  /** The player opens or ends "Add a display". It ends by itself after a while. */
  async pair(on) {
    if (!on || !this.#on) {
      this.#endPairing();
    } else {
      if (this.#pairUntil) clearTimeout(this.#pairUntil);
      this.#pairUntil = setTimeout(() => void this.pair(false), this.#d.pairMs ?? PAIR_MS);
      this.#pairUntil.unref?.();
    }
    await this.#sync();
    this.#d.changed?.();
  }
  /** The player has compared the number and lets this one in. */
  allow(id) {
    const l = [...this.#links].find((x) => x.id === id && x.code);
    if (!l || !this.#pairUntil) return false;
    let added;
    try {
      added = this.#d.store.add(l.name);
    } catch (err) {
      this.#d.warn?.(`Could not save the display: ${err.message}`);
      return false;
    }
    this.#send(l, { t: "key", key: added.key });
    this.#welcome(l, added.id);
    return true;
  }
  async remove(display) {
    this.#d.store.remove(display);
    for (const l of [...this.#links]) if (l.display === display) this.#refuse(l, "removed");
    await this.#sync();
    this.#d.changed?.();
  }
  /** A change of the player's own telemetry, for every display that is on screen. */
  push(f) {
    let text2 = "";
    for (const l of this.#links) {
      if (!l.display || !l.shown) continue;
      if (l.ws.bufferedAmount > BEHIND_BYTES) {
        l.owed = true;
        continue;
      }
      if (l.owed) {
        l.owed = false;
        const whole = this.#d.whole();
        if (whole) this.#send(l, whole);
      } else l.ws.send(text2 ||= JSON.stringify(f));
    }
  }
  // --- the port --------------------------------------------------------------------------------------------------
  /** Open while it is needed, one change after the other. */
  #sync() {
    return this.#opening = this.#opening.then(async () => {
      const want = this.#on && (!!this.#pairUntil || this.#d.store.list.length > 0);
      if (want && !this.listening) await this.#open();
      else if (!want && this.listening) await this.#close();
      if (!want) this.#problem = "";
    });
  }
  async #open() {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
    const problems = [];
    for (const host of ["127.0.0.1", "::1"]) {
      const s = createServer((_q, r) => r.writeHead(404, { connection: "close" }).end());
      s.headersTimeout = 5e3;
      s.maxConnections = 64;
      s.on("upgrade", (req, socket, head) => {
        socket.on("error", () => void 0);
        if (!mayConnect(req, this.port) || this.#links.size >= MAX_LINKS) return void socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        wss.handleUpgrade(req, socket, head, (ws) => this.#accept(ws));
      });
      const code = await new Promise((done) => {
        s.once("error", (e) => done(e.code ?? "error"));
        s.listen({ host, port: this.port, exclusive: true }, () => done(""));
      });
      if (!code) {
        s.on("error", () => void 0);
        this.#servers.push(s);
      } else if (host === "127.0.0.1" || code === "EADDRINUSE") problems.push(code);
    }
    this.#wss = wss;
    if (problems.length) {
      await this.#close();
      this.#problem = problems.includes("EADDRINUSE") ? `Another program uses port ${this.port}.` : `Port ${this.port} could not be opened.`;
      this.#d.warn?.(`Display link not open: ${problems.join(", ")}`);
      return;
    }
    this.#problem = "";
    this.#beat = setInterval(() => this.#checkAlive(), BEAT_MS);
    this.#beat.unref?.();
  }
  async #close() {
    if (this.#beat) clearInterval(this.#beat);
    this.#beat = null;
    for (const l of [...this.#links]) l.ws.terminate();
    const servers = this.#servers;
    this.#servers = [];
    this.#wss?.close();
    this.#wss = null;
    await Promise.all(servers.map((s) => new Promise((done) => (s.close(() => done()), s.closeAllConnections()))));
  }
  // --- a display -------------------------------------------------------------------------------------------------
  #accept(ws) {
    const l = { ws, id: this.#next++, name: "", code: "", display: null, shown: false, owed: false, alive: true, count: 0, since: Date.now(), hello: null };
    this.#links.add(l);
    l.hello = setTimeout(() => ws.terminate(), HELLO_MS);
    ws.on("error", () => void 0);
    ws.on("pong", () => l.alive = true);
    ws.on("message", (data, binary) => {
      const now = Date.now();
      if (now - l.since > 1e4) {
        l.since = now;
        l.count = 0;
      }
      const m = binary || ++l.count > MESSAGES_PER_10S ? null : readMessage(String(data));
      if (!m) return ws.terminate();
      if (m.t === "hello") this.#hello(l, m.key, m.name);
      else if (!l.display) ws.terminate();
      else if (m.t === "show") this.#show(l, m.on);
      else void this.#answer(l, m.id, m.what, m.tag, m.who);
    });
    ws.on("close", () => {
      if (l.hello) clearTimeout(l.hello);
      this.#links.delete(l);
      this.#follow();
      this.#d.changed?.();
    });
  }
  #hello(l, key2, name2) {
    if (l.display || l.code) return l.ws.terminate();
    if (l.hello) clearTimeout(l.hello);
    l.hello = null;
    l.name = name2 || "Display";
    const known = this.#d.store.find(key2);
    if (known) return this.#welcome(l, known.id);
    if (key2) return this.#refuse(l, "removed");
    if (!this.#pairUntil) return this.#refuse(l, "pair");
    const waiting = [...this.#links].filter((x) => x.code);
    if (waiting.length >= MAX_WAITING) return this.#refuse(l, "busy");
    do
      l.code = String(randomInt(1e3, 1e4));
    while (waiting.some((x) => x.code === l.code));
    this.#send(l, { t: "code", code: l.code });
    this.#d.changed?.();
  }
  #welcome(l, display) {
    l.code = "";
    l.display = display;
    this.#send(l, { t: "ok", app: this.#d.appVersion });
    this.#d.changed?.();
  }
  #refuse(l, why) {
    l.display = null;
    l.shown = false;
    this.#send(l, { t: "no", why });
    l.ws.close(4001, why);
    setTimeout(() => l.ws.terminate(), 1e3).unref?.();
    this.#follow();
  }
  #show(l, on) {
    const before = l.shown;
    l.shown = on;
    this.#follow();
    if (on && !before) {
      const whole = this.#d.whole();
      if (whole) this.#send(l, whole);
    }
  }
  async #answer(l, id, what, tag, who) {
    const a = await this.#d.answers.ask(what, tag, who);
    if (!l.display || l.ws.readyState !== l.ws.OPEN) return;
    if (!a.bytes) return this.#send(l, { t: "re", id, status: a.status, ...a.body === void 0 ? {} : { body: a.body } });
    const head = Buffer.alloc(4);
    head.writeUInt32BE(id);
    l.ws.send(Buffer.concat([head, a.bytes]));
  }
  #send(l, m) {
    if (l.ws.readyState === l.ws.OPEN) l.ws.send(JSON.stringify(m));
  }
  /** Nothing is collected for nobody. */
  #follow() {
    const want = [...this.#links].some((l) => l.display && l.shown);
    if (want === this.#following) return;
    this.#following = want;
    this.#d.follow(want);
  }
  #endPairing() {
    if (this.#pairUntil) clearTimeout(this.#pairUntil);
    this.#pairUntil = null;
    for (const l of [...this.#links]) if (l.code) l.code = "", this.#refuse(l, "pair");
  }
  #checkAlive() {
    for (const l of this.#links) {
      if (!l.alive) l.ws.terminate();
      l.alive = false;
      l.ws.ping();
    }
  }
};

// electron/modules/display/store.ts
import { createHash, randomBytes as randomBytes2, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
var MAX_DISPLAYS = 20;
var hashOf = (key2) => createHash("sha256").update(key2).digest("hex");
var isPaired = (x) => typeof x?.id === "string" && typeof x.name === "string" && /^[0-9a-f]{64}$/.test(x.hash) && Number.isFinite(x.addedAt);
var DisplayStore = class {
  #file;
  #list;
  constructor(file) {
    this.#file = file;
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8"));
      this.#list = (Array.isArray(raw) ? raw : []).filter(isPaired).slice(0, MAX_DISPLAYS);
    } catch {
      this.#list = [];
    }
  }
  get list() {
    return this.#list;
  }
  /** The key goes to the display once and is not kept here. The oldest makes room. */
  add(name2, now = Date.now()) {
    const key2 = randomBytes2(32).toString("base64url");
    const id = randomBytes2(8).toString("hex");
    this.#save([...this.#list, { id, name: name2, hash: hashOf(key2), addedAt: now }].slice(-MAX_DISPLAYS));
    return { id, key: key2 };
  }
  find(key2) {
    if (!key2) return null;
    const hash = Buffer.from(hashOf(key2), "hex");
    let hit = null;
    for (const d of this.#list) if (timingSafeEqual(Buffer.from(d.hash, "hex"), hash)) hit = d;
    return hit;
  }
  remove(id) {
    this.#save(this.#list.filter((d) => d.id !== id));
  }
  #save(next) {
    this.#list = next;
    fs.writeFileSync(`${this.#file}.tmp`, JSON.stringify(next, null, 2), { mode: 384 });
    fs.renameSync(`${this.#file}.tmp`, this.#file);
  }
};

// test/display/link.test.ts
var freePort = () => new Promise((done) => {
  const s = createServer2();
  s.listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    s.close(() => done(port));
  });
});
var until = async (ok, what = "it") => {
  for (let i = 0; i < 200; i++) {
    if (ok()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`waited for ${what}`);
};
var me = (more = {}) => ({ t: "me", at: 1, status: "streaming", cfg: true, channel: "LIVE", fps: 10, lastFrameAt: 1, name: "Test_Ava", account: "", look: "default", snapshot: {}, local: null, ...more });
async function setup(t, o = {}) {
  const dir = fs2.mkdtempSync(path.join(os.tmpdir(), "displays-"));
  const file = path.join(dir, "displays.json");
  const port = await freePort();
  const follows = [];
  const asked = [];
  const make = () => new DisplayLink({
    store: new DisplayStore(file),
    appVersion: "9.9.9",
    port,
    pairMs: o.pairMs,
    whole: () => me({ events: [] }),
    follow: (on) => follows.push(on),
    answers: o.answers ?? { ask: async (what, tag) => (asked.push(`${what} ${tag}`), { status: 200, body: { what } }) }
  });
  const link = make();
  const open = /* @__PURE__ */ new Set();
  const display = (headers = { origin: "null" }, url = `ws://127.0.0.1:${port}/v1`) => {
    const ws = new WebSocket(url, { headers });
    open.add(ws);
    const d = { ws, heard: [], bytes: [], closed: false, opened: false, say: (m) => ws.send(typeof m === "string" ? m : JSON.stringify(m)), ready: Promise.resolve() };
    ws.on("message", (x, bin) => bin ? d.bytes.push(x) : d.heard.push(JSON.parse(String(x))));
    ws.on("error", () => void 0);
    ws.on("close", () => d.closed = true);
    d.ready = new Promise((done) => {
      ws.on("open", () => {
        d.opened = true;
        done();
      });
      ws.on("close", () => done());
    });
    return d;
  };
  const paired = async (l = link) => {
    await l.setOn(true);
    await l.pair(true);
    const d = display();
    await d.ready;
    d.say({ t: "hello", name: "iCUE" });
    await until(() => l.state().waiting.length, "the number");
    l.allow(l.state().waiting[0].id);
    await until(() => d.heard.some((m) => m.t === "ok"), "ok");
    return { d, key: d.heard.find((m) => m.t === "key").key };
  };
  t.after(async () => {
    for (const ws of open) ws.terminate();
    await link.stop();
    fs2.rmSync(dir, { recursive: true, force: true });
  });
  return { link, make, display, paired, follows, asked, port, file };
}
test("on, but nothing listens before the player adds a display; off closes it", async (t) => {
  const { link, display, paired } = await setup(t);
  await link.setOn(true);
  assert.equal(link.listening, false);
  const none = display();
  await none.ready;
  assert.equal(none.opened, false);
  const { d } = await paired();
  await link.pair(false);
  assert.equal(link.listening, true, "stays open for the display that was added");
  await link.setOn(false);
  await until(() => d.closed);
  assert.equal(link.listening, false);
  await link.pair(true);
  assert.equal(link.listening, false, "adding does nothing while it is off");
});
test("websites and other names for this PC are refused before a word is said", async (t) => {
  const { link, display, port } = await setup(t);
  await link.setOn(true);
  await link.pair(true);
  const tries = [
    [{ origin: "https://evil.example" }],
    [{ origin: "http://localhost:3000" }],
    [{ origin: `http://127.0.0.1:${port}` }],
    [{ origin: "https://voidlog.gg" }],
    [{ origin: "chrome-extension://abc" }],
    [{ origin: "null", host: "evil.example" }],
    [{ origin: "null", host: `evil.example:${port}` }],
    [{ origin: "null", host: "localhost" }],
    [{ origin: "null" }, `ws://127.0.0.1:${port}/`]
  ];
  for (const [h, url] of tries) {
    const d = display(h, url);
    await d.ready;
    assert.equal(d.opened, false, JSON.stringify(h));
  }
  const plain = await fetch(`http://127.0.0.1:${port}/v1`);
  assert.deepEqual([plain.status, plain.headers.get("access-control-allow-origin"), await plain.text()], [404, null, ""]);
  for (const h of [{ origin: "null" }, { origin: "file://" }, {}]) {
    const d = display(h);
    await d.ready;
    assert.equal(d.opened, true, JSON.stringify(h));
  }
});
test("nothing but a number before Allow, and only while the player is adding displays", async (t) => {
  const { link, display, paired, follows, asked } = await setup(t);
  const { key: key2 } = await paired();
  await link.pair(false);
  const frame = display();
  await frame.ready;
  frame.say({ t: "hello" });
  await until(() => frame.closed);
  assert.deepEqual(frame.heard, [{ t: "no", why: "pair" }]);
  assert.equal(link.state().waiting.length, 0);
  await link.pair(true);
  const w = display();
  await w.ready;
  w.say({ t: "hello", name: "iCUE" });
  await until(() => w.heard.length);
  assert.deepEqual(w.heard, [{ t: "code", code: link.state().waiting[0].code }]);
  link.push(me());
  w.say({ t: "show", on: true });
  await until(() => w.closed, "thrown out for asking too early");
  assert.equal(w.heard.length, 1);
  assert.deepEqual([follows, asked], [[], []]);
  const wrong = display();
  await wrong.ready;
  wrong.say({ t: "hello", key: key2.replace(/^./, (c) => c === "A" ? "B" : "A") });
  await until(() => wrong.closed);
  assert.deepEqual(wrong.heard, [{ t: "no", why: "removed" }]);
});
test("the key lets it in again after a restart; only its hash is on disk; Remove ends it at once", async (t) => {
  const { link, make, display, paired, file } = await setup(t);
  const { key: key2 } = await paired();
  assert.ok(!fs2.readFileSync(file, "utf8").includes(key2));
  if (process.platform !== "win32") assert.equal(fs2.statSync(file).mode & 63, 0);
  await link.stop();
  const second = make();
  t.after(() => second.stop());
  await second.setOn(true);
  const d = display();
  await d.ready;
  d.say({ t: "hello", key: key2 });
  await until(() => d.heard.length);
  assert.deepEqual(d.heard, [{ t: "ok", app: "9.9.9" }]);
  assert.deepEqual(second.state().displays.map((x) => [x.name, x.connected]), [["iCUE", true]]);
  await second.remove(second.state().displays[0].id);
  await until(() => d.closed);
  assert.deepEqual(d.heard.at(-1), { t: "no", why: "removed" });
  assert.equal(second.listening, false);
  assert.equal(fs2.readFileSync(file, "utf8").trim(), "[]");
});
test("data goes to displays on screen only, and is collected for nobody else", async (t) => {
  const { link, paired, follows, asked } = await setup(t);
  const { d } = await paired();
  link.push(me({ name: "not yet" }));
  d.say({ t: "show", on: true });
  await until(() => d.heard.some((m) => m.t === "me"));
  link.push(me({ name: "second" }));
  await until(() => d.heard.at(-1).name === "second");
  assert.ok(!d.heard.some((m) => m.name === "not yet"));
  d.say({ t: "ask", id: 7, what: "board", tag: "VOID" });
  await until(() => d.heard.at(-1).t === "re");
  assert.deepEqual([d.heard.at(-1), asked], [{ t: "re", id: 7, status: 200, body: { what: "board" } }, ["board VOID"]]);
  d.say({ t: "show", on: false });
  await until(() => follows.length === 2);
  d.say({ t: "show", on: true });
  await until(() => follows.length === 3);
  d.ws.close();
  await until(() => follows.length === 4);
  assert.deepEqual(follows, [true, false, true, false]);
});
test("noise, big messages and floods end the connection; waiting displays are few and time out", async (t) => {
  const { link, display, paired } = await setup(t, { pairMs: 700 });
  const bad = ["x", '{"t":"ask","id":1,"what":"token"}', JSON.stringify({ t: "hello", name: "a".repeat(5e3) })];
  await link.setOn(true);
  await link.pair(true);
  for (const m of bad) {
    const d2 = display();
    await d2.ready;
    d2.say(m);
    await until(() => d2.closed, m.slice(0, 30));
  }
  const many = Array.from({ length: MAX_WAITING + 1 }, () => display());
  for (const d2 of many) {
    await d2.ready;
    d2.say({ t: "hello" });
  }
  await until(() => many.every((d2) => d2.heard.length));
  assert.deepEqual(many.at(-1).heard, [{ t: "no", why: "busy" }]);
  assert.equal(new Set(link.state().waiting.map((w) => w.code)).size, MAX_WAITING);
  await until(() => many.every((d2) => d2.closed), "the end of adding");
  assert.deepEqual([link.state().pairing, link.listening], [false, false]);
  const { d } = await paired();
  for (let i = 0; i < 100; i++) d.say({ t: "show", on: true });
  await until(() => d.closed, "the flood");
});
test("a port in use is said in Settings", async (t) => {
  const { link, port } = await setup(t);
  const other = createServer2();
  await new Promise((done) => other.listen(port, "127.0.0.1", done));
  await link.setOn(true);
  await link.pair(true);
  assert.match(link.state().problem, /Another program/);
  assert.equal(link.listening, false);
  await new Promise((done) => other.close(done));
  await link.pair(true);
  assert.deepEqual([link.state().problem, link.listening], ["", true]);
});
test("questions: one request for several displays, stills by key only, nothing kept of another account", async (t) => {
  let now = 0;
  let signedIn = true;
  const gets = [];
  const jpeg = new Uint8Array([255, 216, 1, 2]);
  let still = jpeg;
  let status = 200;
  const key2 = sessionKeys();
  const answers = new DisplayAnswers({
    key: key2,
    now: () => now,
    isSignedIn: () => signedIn,
    get: async (p) => (gets.push(p), { status, body: { players: [], frames: [{ userId: "user-0002", username: "Test_Bo", at: "2026-01-01T00:00:00Z" }] } }),
    getBytes: async (p) => (gets.push(p), { status: 200, bytes: still })
  });
  const { paired } = await setup(t, { answers });
  await Promise.all([answers.ask("board", "VOID", ""), answers.ask("board", "void", "")]);
  assert.deepEqual(gets.splice(0), ["/telemetry/board/org/VOID"]);
  now += 5e3;
  await answers.ask("board", "VOID", "");
  assert.equal(gets.splice(0).length, 1);
  const who = key2.person("user-0002");
  assert.deepEqual(await answers.ask("cam", "", who), { status: 404 }, "not listed yet");
  now += 2e4;
  await answers.ask("cams", "VOID", "");
  const { d } = await paired();
  d.say({ t: "ask", id: 9, what: "cam", who });
  await until(() => d.bytes.length);
  assert.deepEqual([...d.bytes[0]], [0, 0, 0, 9, ...jpeg]);
  assert.deepEqual(gets.splice(0), ["/telemetry/bodycam/org/VOID", "/telemetry/bodycam/org/VOID/user-0002/frame"]);
  still = new Uint8Array(STILL_MAX + 1).fill(255);
  now += 2e4;
  assert.equal((await answers.ask("cam", "", who)).status, 415);
  status = 429;
  await answers.ask("orgs", "", "");
  gets.length = 0;
  now += 59e3;
  assert.equal((await answers.ask("orgs", "", "")).status, 429);
  assert.equal(gets.length, 0, "waits a minute after a 429");
  answers.forget();
  now += 2e4;
  assert.deepEqual(await answers.ask("cam", "", who), { status: 404 });
  signedIn = false;
  assert.deepEqual(await answers.ask("orgs", "", ""), { status: 401 });
});
