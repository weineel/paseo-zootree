import type { PluginSerializableIcon } from "@getpaseo/plugin/client";

// Task cards growing from shared roots, colored by the host.
export const zootreeIcon: PluginSerializableIcon = {
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="2.75" y="2.75" width="18.5" height="18.5" rx="3.5" />
    <g transform="translate(0 0.6)">
      <g fill="currentColor" stroke="none">
        <rect x="6" y="5.6" width="5" height="2.8" rx="1" />
        <rect x="6" y="10" width="5" height="2.5" rx="1" />
        <rect x="13" y="5.6" width="5" height="2.25" rx="1" />
        <rect x="13" y="9.5" width="5" height="3" rx="1" />
      </g>
      <path d="M6 14h12M12 14v3.2M12 14.8c0 1-.9 1.55-2.25 2.15M12 14.8c0 1 .9 1.55 2.25 2.15" />
    </g>
  </svg>`,
};
