/** The map's arithmetic, against the tile numbers every server agrees on. */

import { describe, expect, it } from "vitest";
import {
	boundCamera,
	type Camera,
	fitCamera,
	type LatLng,
	MAX_LATITUDE,
	panCamera,
	project,
	revealPoint,
	toFrame,
	unproject,
	visibleTiles,
	worldSize,
	zoomCamera,
} from "../../src/lib/mercator.js";

const FRAME = { width: 600, height: 400 };
const RANGE = { min: 0, max: 19 };
const NONE = { top: 0, right: 0, bottom: 0, left: 0 };
const GENEVA = { lat: 46.204, lng: 6.143 };

/** The tile of a place, by the formula of the OpenStreetMap wiki. */
const tileOf = ({ lat, lng }: LatLng, z: number) => {
	const angle = (lat * Math.PI) / 180;
	return {
		x: Math.floor(((lng + 180) / 360) * 2 ** z),
		y: Math.floor(((1 - Math.asinh(Math.tan(angle)) / Math.PI) / 2) * 2 ** z),
	};
};

describe("mercator", () => {
	it("agrees with the tile numbers of OpenStreetMap", () => {
		for (const place of [
			GENEVA,
			{ lat: -33.87, lng: 151.21 },
			{ lat: 64.15, lng: -21.94 },
		])
			for (const z of [0, 3, 10, 17]) {
				const { x, y } = project(place);
				expect({
					x: Math.floor(x * 2 ** z),
					y: Math.floor(y * 2 ** z),
				}).toEqual(tileOf(place, z));
			}
	});

	it("comes back to the same place, and stops at the ends of the map", () => {
		const back = unproject(project(GENEVA));
		expect(back.lat).toBeCloseTo(GENEVA.lat, 9);
		expect(back.lng).toBeCloseTo(GENEVA.lng, 9);
		expect(project({ lat: 90, lng: 0 }).y).toBeCloseTo(0, 9);
		expect(project({ lat: -90, lng: 0 }).y).toBeCloseTo(1, 9);
		expect(unproject({ x: 1.25, y: 0 })).toEqual({
			lat: expect.closeTo(MAX_LATITUDE, 6),
			lng: -90,
		});
	});

	it("covers the frame at any zoom", () => {
		const far = boundCamera({ x: 0.5, y: 0, zoom: -3 }, FRAME, RANGE);
		expect(worldSize(far.zoom)).toBeCloseTo(600, 6);
		expect(toFrame({ x: 0.5, y: 0 }, far, FRAME).y).toBeCloseTo(0, 6);
		const south = panCamera({ x: 0.5, y: 0.5, zoom: 3 }, 0, -1e6, FRAME, RANGE);
		expect(toFrame({ x: 0.5, y: 1 }, south, FRAME).y).toBeCloseTo(400, 6);
	});

	it("holds the ground under the pointer while it zooms, at a bound too", () => {
		const camera = { ...project(GENEVA), zoom: 18.5 };
		const at = { x: 90, y: 310 };
		const ground = (seen: Camera) => ({
			x: seen.x + (at.x - 300) / worldSize(seen.zoom),
			y: seen.y + (at.y - 200) / worldSize(seen.zoom),
		});
		for (const zoom of [12, 25]) {
			const next = zoomCamera(camera, zoom, at, FRAME, RANGE);
			expect(next.zoom).toBe(Math.min(zoom, 19));
			expect(ground(next).x).toBeCloseTo(ground(camera).x, 12);
			expect(ground(next).y).toBeCloseTo(ground(camera).y, 12);
		}
	});

	it("frames places on both sides of the 180th meridian together", () => {
		const points = [
			{ lat: -17.7, lng: 178 },
			{ lat: -13.8, lng: -172 },
			{ lat: -21.1, lng: -175 },
		].map(project);
		const insets = { top: 60, right: 40, bottom: 50, left: 30 };
		const camera = fitCamera(points, FRAME, insets, RANGE);
		expect(camera.zoom).toBeGreaterThan(4);
		expect(Number.isInteger(camera.zoom)).toBe(true);
		for (const point of points) {
			const { x, y } = toFrame(point, camera, FRAME);
			expect(x).toBeGreaterThanOrEqual(30);
			expect(x).toBeLessThanOrEqual(560);
			expect(y).toBeGreaterThanOrEqual(60);
			expect(y).toBeLessThanOrEqual(350);
		}
	});

	it("frames one place in the middle, at the closest zoom allowed", () => {
		const point = project(GENEVA);
		const camera = fitCamera([point], FRAME, NONE, { min: 0, max: 15 });
		expect(camera.zoom).toBe(15);
		expect(toFrame(point, camera, FRAME)).toEqual({
			x: expect.closeTo(300, 6),
			y: expect.closeTo(200, 6),
		});
	});

	it("moves no more than it takes to show a place", () => {
		const camera = { ...project(GENEVA), zoom: 10 };
		const insets = { top: 50, right: 50, bottom: 50, left: 50 };
		expect(revealPoint(camera, camera, FRAME, insets, RANGE)).toBe(camera);
		const east = { x: camera.x + 900 / worldSize(10), y: camera.y };
		const next = revealPoint(east, camera, FRAME, insets, RANGE);
		expect(toFrame(east, next, FRAME).x).toBeCloseTo(550, 6);
		expect(next.y).toBe(camera.y);
	});

	it("gives the tiles that show, edge to edge, and no other", () => {
		for (const zoom of [3, 7.37, 12.81]) {
			const tiles = visibleTiles(
				Math.round(zoom),
				{ ...project(GENEVA), zoom },
				FRAME,
			);
			const area = tiles.reduce((sum, tile) => {
				const width =
					Math.min(600, tile.left + tile.width) - Math.max(0, tile.left);
				const height =
					Math.min(400, tile.top + tile.height) - Math.max(0, tile.top);
				expect(width).toBeGreaterThan(0);
				expect(height).toBeGreaterThan(0);
				return sum + width * height;
			}, 0);
			// Neither a gap nor an overlap.
			expect(area).toBe(600 * 400);
		}
	});

	it("repeats the world sideways, never up or down", () => {
		const tiles = visibleTiles(2, { x: 0, y: 0.5, zoom: 2 }, FRAME);
		expect(new Set(tiles.map(({ x }) => x))).toEqual(new Set([2, 3, 0, 1]));
		expect(Math.min(...tiles.map(({ column }) => column))).toBe(-2);
		const polar = visibleTiles(2, { x: 0.5, y: 0, zoom: 2 }, FRAME);
		expect(polar.every(({ y }) => y >= 0 && y < 4)).toBe(true);
		expect(
			visibleTiles(2, { x: 0, y: 0, zoom: 2 }, { width: 0, height: 0 }),
		).toEqual([]);
	});
});
