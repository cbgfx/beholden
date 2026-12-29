import { Icon as OfflineIcon, type IconProps } from "@iconify/react/offline";
import { useEffect, useState } from "react";

type Catalog = { paths: Readonly<Record<string, string>>; names: string[] };
let catalog: Catalog | undefined;

export function useGameIconCatalog() {
  const [icons, setIcons] = useState(catalog);
  useEffect(() => {
    if (icons) return;
    let active = true;
    void import("./gameIconPaths").then(({ default: paths }) => {
      catalog ??= { paths, names: Object.keys(paths) };
      if (active) setIcons(catalog);
    }).catch(() => {
      if (active) setIcons({ paths: {}, names: [] });
    });
    return () => { active = false; };
  }, [icons]);
  return icons;
}

export function Icon({ icon, ...props }: Omit<IconProps, "icon"> & { icon: string }) {
  const name = icon.replace(/^game-icons:/, "");
  const paths = useGameIconCatalog()?.paths;
  // Imported records may refer to a symbol outside the curated set. Keep the stored ID.
  const body = paths && (Object.hasOwn(paths, name) ? paths[name] : paths.targeted);
  return body ? <OfflineIcon {...props} icon={{ body, width: 512, height: 512 }} /> :
    <span aria-hidden style={{ display: "inline-block", width: props.width, height: props.height }} />;
}
