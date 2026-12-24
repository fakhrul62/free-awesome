"use strict";

// Runs before the page is drawn, so a saved theme never flashes the wrong colours
try {
  const theme = localStorage.getItem("apiro-theme");
  if (theme) document.documentElement.dataset.theme = JSON.parse(theme);
} catch {
  // Storage is blocked, so follow the system theme
}
