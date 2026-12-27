import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isComputerName } from '../../shared/computer-name';

test("the game's characters are told from player handles", () => {
  for (const n of ['Shipjacker_HUB_Medium_01_001', 'PU_Human_Enemy_GroundCombat_NPC_soldier', 'NPC_Archetype-Human', 'Guard_Station_02_014', 'Pilot_123456789012']) assert.ok(isComputerName(n), n);
  for (const n of ['Test_Ava', 'Test_Bo_99', 'Test-Player_2001', 'xX_Test_Xx', 'Test_01', 'Test_010190', 'Test_19900101']) assert.ok(!isComputerName(n), n);
});
