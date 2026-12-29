import { Icon } from "@beholden/shared/ui/LocalIcon";

export function GameIcon({ icon, size = 16 }: { icon: string; size?: number }) {
  return <Icon icon={icon} width={size} height={size} aria-hidden />;
}
