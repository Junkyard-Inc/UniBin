import type { Bin } from "../features/bins/BinsLayer/BinsLayer";

export const MOCK_BINS: Bin[] = [
  // Cluster 1: Very close bins (to test clustering and spiderfy at high zoom)
  { lat: 44.8015, lng: 10.3279, type: "plastic", status: "active" },
  { lat: 44.8016, lng: 10.3280, type: "paper", status: "active" },
  { lat: 44.8014, lng: 10.3278, type: "glass", status: "active" },
  { lat: 44.8015, lng: 10.3281, type: "organic", status: "active" },

  // Cluster 2: Nearby area (few hundred meters away)
  { lat: 44.8032, lng: 10.3295, type: "plastic" },
  { lat: 44.8034, lng: 10.3298, type: "paper" },
  { lat: 44.8029, lng: 10.3290, type: "general" },

  // Isolated bins (to test single markers)
  { lat: 44.7995, lng: 10.3250, type: "glass" },
  { lat: 44.8045, lng: 10.3320, type: "organic" },
  { lat: 44.7980, lng: 10.3310, type: "plastic" },
];