/** The made-up ship of the theme preview: one side of the shield down, so the alarm colours can be seen too. */
const SHIPS: Record<string, [className: string, maker: string]> = {
  aopoa: ['XIAN_Scout', 'Aopoa'], banu: ['BANU_Defender', 'Banu'], kruger: ['KRIG_P72_Archimedes', 'Kruger Intergalactic'],
  aegis: ['AEGS_Gladius', 'Aegis Dynamics'], anvil: ['ANVL_Carrack', 'Anvil Aerospace'], argo: ['ARGO_MOLE', 'Argo Astronautics'],
  co: ['CNOU_Nomad', 'Consolidated Outland'], crusader: ['CRUS_Spirit_C1', 'Crusader Industries'], drake: ['DRAK_Cutlass_Black', 'Drake Interplanetary'],
  esperia: ['ESPR_Prowler', 'Esperia'], gatac: ['GAMA_Syulen', 'Gatac Manufacture'], mirai: ['MRAI_Guardian', 'Mirai'],
  misc: ['MISC_Freelancer', 'MISC'], origin: ['ORIG_300i', 'Origin Jumpworks'], vanduul: ['VNCL_Scythe', 'Vanduul'], greys: ['GLSN_Shiv', "Grey's Market"],
};
const ON = 'ANNUNCIATOR_STATE_NOMINAL', OFF = 'ANNUNCIATOR_STATE_OFF', BAD = 'ANNUNCIATOR_STATE_MAJOR_ON';

export function shipForPreview(theme: string) {
  const [class_name, manufacturer] = SHIPS[theme] ?? ['RSI_Constellation_Andromeda', 'Roberts Space Industries'];
  return {
    actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', seat_name: `${class_name}_SCItem_Seat_Pilot` }, vitals: {} },
    vehicle: {
      state: {
        class_name, manufacturer, type: 'VEHICLE_TYPE_SPACESHIP', health: 0.86,
        shields: { level: 0.62, faces: [1, 0.78, 0, 0.7] },
        power: { powerplants: true, coolers: true, life_support: true, weapons: true, sensors: true, engines: true, shield_generators: true },
        annunciators: { pwr: ON, wpn: ON, thr: ON, shld: BAD, cool: ON, qdrv: OFF, radr: ON, prox: ON, hit: ON, misl: ON },
        doors: { open_state: 'DOOR_OPEN_STATE_CLOSED', lock_state: 'DOOR_LOCK_STATE_LOCKED' },
        master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' },
        flight: { state: { gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' }, instruments: { speed: 214, boost: { reserves: 0.8 }, g_meter: { current: 1.2 }, hydrogen_fuel: 0.74, quantum_fuel: 0.51 } },
      },
    },
  };
}
