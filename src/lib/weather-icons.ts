/** WMO code -> emoji + short words, for the day cards. */
export function describeCode(code: number | null): { icon: string; text: string } {
  if (code === null) return { icon: "·", text: "Unknown" };
  if (code === 0) return { icon: "☀️", text: "Clear" };
  if (code <= 2) return { icon: "🌤️", text: "Partly cloudy" };
  if (code === 3) return { icon: "☁️", text: "Overcast" };
  if (code === 45 || code === 48) return { icon: "🌫️", text: "Fog" };
  if (code >= 51 && code <= 55) return { icon: "🌦️", text: "Drizzle" };
  if (code === 56 || code === 57 || code === 66 || code === 67) return { icon: "🧊", text: "Freezing rain" };
  if (code >= 61 && code <= 65) return { icon: "🌧️", text: "Rain" };
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: "🌨️", text: "Snow" };
  if (code >= 80 && code <= 82) return { icon: "🌧️", text: "Showers" };
  if (code >= 95) return { icon: "⛈️", text: "Thunderstorms" };
  return { icon: "☁️", text: "Cloudy" };
}
