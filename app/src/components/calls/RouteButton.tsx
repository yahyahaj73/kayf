import { ComponentProps, useState, useSyncExternalStore } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { callRoute, hasHeadset, RouteKind } from '@/calls/route';
import { callSound } from '@/calls/sound';
import { Sheet } from '@/components/Sheet';
import { CallButton } from './CallButton';

type Icon = ComponentProps<typeof Ionicons>['name'];
const ICON: Record<RouteKind, Icon> = {
  earpiece: 'volume-medium',
  speaker: 'volume-high',
  wired: 'headset',
  bluetooth: 'bluetooth',
};
const NAME: Record<RouteKind, string> = {
  earpiece: 'الجوال',
  speaker: 'السماعة الخارجية',
  wired: 'سماعة السلك',
  bluetooth: 'البلوتوث',
};

/** «السماعة»: on / off, or a list of what is connected when there is a headset. */
export function RouteButton({ onTouch }: { onTouch?: () => void }) {
  const route = useSyncExternalStore(callRoute.subscribe, callRoute.get, callRoute.get);
  const [open, setOpen] = useState(false);
  const speaker = route.kind === 'speaker';
  return (
    <>
      <CallButton
        icon={ICON[route.kind]}
        label="السماعة"
        on={speaker}
        onPress={() => {
          onTouch?.();
          if (hasHeadset(route)) setOpen(true);
          else callSound.pickRoute(speaker ? 'earpiece' : 'speaker');
        }}
      />
      <Sheet
        visible={open}
        title="وين يطلع الصوت"
        options={route.options.map((o) => ({
          key: o.kind,
          label: `${NAME[o.kind]}${o.name && (o.kind === 'bluetooth' || o.kind === 'wired') ? ` · ${o.name}` : ''}`,
          icon: o.kind === route.kind ? ('checkmark-circle' as const) : ICON[o.kind],
        }))}
        onPick={(k) => {
          setOpen(false);
          onTouch?.();
          callSound.pickRoute(k as RouteKind);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
