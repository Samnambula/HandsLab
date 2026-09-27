import React from "react";

type Props = { id: string; size?: number };

const common = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export default function MaterialIcon({ id, size = 34 }: Props) {
  const body = (() => {
    switch (id) {
      case "coin": case "copper": return <><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="5"/><path d="M9.5 12h5M12 9.5v5"/></>;
      case "oil": return <><path d="M9 3h6v3l2 2v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8l2-2V3Z"/><path d="M9 11h6M10 3h4"/><path d="M12 13c1.4 1.6 2 2.5 2 3.4a2 2 0 0 1-4 0c0-.9.6-1.8 2-3.4Z"/></>;
      case "water": return <><path d="M12 2.8S6.8 9 6.8 13.4a5.2 5.2 0 0 0 10.4 0C17.2 9 12 2.8 12 2.8Z"/><path d="M9.2 14.2c.3 1.5 1.3 2.3 2.8 2.5"/></>;
      case "hot_water": return <><path d="M6 9h11v8a4 4 0 0 1-4 4H10a4 4 0 0 1-4-4V9Z"/><path d="M17 11h1.2a2.8 2.8 0 0 1 0 5.6H17"/><path d="M9 6c-1-1.4.9-2 .1-3.5M13 6c-1-1.4.9-2 .1-3.5"/></>;
      case "vinegar": case "bottle": return <><path d="M9 3h6v3l2 2v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8l2-2V3Z"/><path d="M9 11h6"/></>;
      case "soda": return <><path d="M8 7h8l1 13H7L8 7Z"/><path d="M9 4h6v3H9z"/><circle cx="10" cy="14" r=".8"/><circle cx="14" cy="16" r=".8"/></>;
      case "tablet": return <><circle cx="12" cy="12" r="8"/><path d="M8.5 8.5l7 7M15.5 8.5l-7 7"/></>;
      case "food_coloring": return <><path d="M9 3h6v4l2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9l2-2V3Z"/><path d="M12 11s2.2 2.2 2.2 3.7a2.2 2.2 0 0 1-4.4 0C9.8 13.2 12 11 12 11Z"/></>;
      case "paper": return <><path d="M6 3h9l3 3v15H6z"/><path d="M15 3v4h4M9 11h6M9 15h6"/></>;
      case "lemon": case "lemons": return <><path d="M6.5 12c0-4 3-7 7-7 2 0 3.5.7 4.8 2-1.1 1.5-1.7 3.2-1.7 5s.6 3.5 1.7 5c-1.3 1.3-2.8 2-4.8 2-4 0-7-3-7-7Z"/><path d="M16.8 5.8 19 4"/></>;
      case "sugar": return <><path d="m12 4 6 3.5v7L12 18l-6-3.5v-7L12 4Z"/><path d="m6 7.5 6 3.5 6-3.5M12 11v7"/></>;
      case "glass": return <><path d="M7 4h10l-1 16H8L7 4Z"/><path d="M8 10h8"/></>;
      case "zinc": return <><path d="M11 3v12"/><path d="m8 15 3 6 3-6"/><path d="M8 6h6"/></>;
      case "wire": return <><path d="M4 8c5 0 2 8 7 8s2-8 7-8"/><circle cx="4" cy="8" r="1.5"/><circle cx="18" cy="8" r="1.5"/></>;
      case "needle": return <><path d="M5 19 18 6"/><path d="m15 5 3 3"/><circle cx="18.5" cy="5.5" r="1.5"/></>;
      case "magnet": return <><path d="M7 4v8a5 5 0 0 0 10 0V4"/><path d="M7 8h4M13 8h4"/></>;
      case "cork": return <><path d="M8 5h8l-1 14H9L8 5Z"/><path d="M8 8h8M9 15h6"/></>;
      case "egg": return <><path d="M12 3c-3 0-6 5.7-6 10a6 6 0 1 0 12 0c0-4.3-3-10-6-10Z"/></>;
      case "seeds": return <><ellipse cx="9" cy="13" rx="3" ry="5" transform="rotate(-30 9 13)"/><ellipse cx="15" cy="11" rx="2.7" ry="4.5" transform="rotate(28 15 11)"/><path d="M12 18v3"/></>;
      case "cotton": return <><circle cx="9" cy="12" r="4"/><circle cx="14" cy="10" r="4"/><circle cx="15" cy="15" r="4"/><circle cx="10" cy="16" r="4"/></>;
      case "bag": return <><path d="M6 8h12l-1 13H7L6 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></>;
      case "balloon": return <><path d="M12 3a6 6 0 0 0-6 6c0 4 3 6.5 6 8 3-1.5 6-4 6-8a6 6 0 0 0-6-6Z"/><path d="m10.5 17 1.5 2 1.5-2M12 19v2"/></>;
      case "wool": return <><path d="M6 14c-2-3 1-6 4-4-1-4 5-5 6-1 4-1 5 5 2 7-1 4-7 5-9 2-2 1-5-1-3-4Z"/><path d="M8 16c2-2 6-2 8 0"/></>;
      default: return <><circle cx="12" cy="12" r="8"/><path d="M9 12h6M12 9v6"/></>;
    }
  })();
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" {...common}>{body}</svg>;
}
