-- 출퇴근 루틴: a bus leg may watch more buses at the same stop (lib/alert-input.ts AlsoRoute [{routeId, routeName, staOrder}],
-- up to 3). The Worker notifies for whichever comes first. null = only route_id, like every alert before this.
alter table alerts add column if not exists also_routes jsonb;
