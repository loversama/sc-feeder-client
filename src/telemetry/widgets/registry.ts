import type { Component } from 'vue';
import ShipWidget from './ShipWidget.vue';
import HullWidget from './HullWidget.vue';
import FlightWidget from './FlightWidget.vue';
import FuelWidget from './FuelWidget.vue';
import SystemsWidget from './SystemsWidget.vue';
import PowerWidget from './PowerWidget.vue';
import AssistsWidget from './AssistsWidget.vue';
import WeaponsWidget from './WeaponsWidget.vue';
import CabinWidget from './CabinWidget.vue';
import VitalsWidget from './VitalsWidget.vue';
import FootVitalsWidget from './FootVitalsWidget.vue';
import EnvironmentWidget from './EnvironmentWidget.vue';
import TimelineWidget from './TimelineWidget.vue';
import TrendsWidget from './TrendsWidget.vue';
import SessionWidget from './SessionWidget.vue';
import QuantumWidget from './QuantumWidget.vue';
import LocationWidget from './LocationWidget.vue';
import ContractWidget from './ContractWidget.vue';
import StatusWidget from './StatusWidget.vue';
import BodycamsWidget from './BodycamsWidget.vue';
import OrgWidget from './OrgWidget.vue';
import PartyWidget from './PartyWidget.vue';
import FootFigureWidget from './FootFigureWidget.vue';
import LastShipWidget from './LastShipWidget.vue';
import CrewWidget from './CrewWidget.vue';
import GearWidget from './GearWidget.vue';
import FootTrendsWidget from './FootTrendsWidget.vue';

export const WIDGETS: Record<string, Component> = {
  ship: ShipWidget,
  hull: HullWidget,
  flight: FlightWidget,
  fuel: FuelWidget,
  systems: SystemsWidget,
  power: PowerWidget,
  assists: AssistsWidget,
  weapons: WeaponsWidget,
  cabin: CabinWidget,
  vitals: VitalsWidget,
  footvitals: FootVitalsWidget,
  environment: EnvironmentWidget,
  timeline: TimelineWidget,
  trends: TrendsWidget,
  session: SessionWidget,
  quantum: QuantumWidget,
  location: LocationWidget,
  contract: ContractWidget,
  status: StatusWidget,
  bodycams: BodycamsWidget,
  org: OrgWidget,
  party: PartyWidget,
  figure: FootFigureWidget,
  gear: GearWidget,
  foottrends: FootTrendsWidget,
  lastship: LastShipWidget,
  crew: CrewWidget,
};
