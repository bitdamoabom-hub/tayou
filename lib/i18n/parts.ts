// Every screen group's dictionary, in one list. Add a new lib/i18n/dict/<group>.ts here.
import common from './dict/common.ts';
import shell from './dict/shell.ts';
import home from './dict/home.ts';
import bus from './dict/bus.ts';
import alerts from './dict/alerts.ts';
import town from './dict/town.ts';
import me from './dict/me.ts';
import subway from './dict/subway.ts';
import server from './dict/server.ts';
import route from './dict/route.ts';
import promo from './dict/promo.ts';
import travel from './dict/travel.ts';
import v3 from './dict/v3.ts';

export const PARTS = [common, shell, home, bus, alerts, town, me, subway, server, route, promo, travel, v3] as const;
