/**
 * The two class helpers shadcn is built on, plus the prop plumbing Aurora
 * needs in their place.
 *
 * `cn` comes from aurora (clsx + tailwind-merge, already written from scratch
 * there); `cva` is reimplemented here. Between them nebula adds no runtime
 * dependency at all — the same call the workspace made for `cn` itself.
 */

export {
	type AnsiSpan,
	type AnsiStyle,
	ansiClass,
	parseAnsi,
	rgbToAnsi,
	stripAnsi,
} from "./ansi.js";
export {
	type EdgeGeometry,
	type EdgeType,
	edgeGeometry,
	graphOrder,
} from "./canvasGeometry.js";
export { type ClassValue, clsx, cn, twMerge } from "./cn.js";
export {
	type ColorFormat,
	formatColor,
	type Hsva,
	hsvaToRgba,
	type Oklch,
	oklchToRgba,
	parseColor,
	type Rgba,
	rgbaToHsva,
	rgbaToOklch,
	sameColor,
} from "./color.js";
export {
	commandScore,
	matchedIndices,
	prepareScoreText,
	type ScoreText,
	scorePrepared,
} from "./commandScore.js";
export {
	type CommitEdge,
	type CommitNode,
	type CommitRow,
	commitEdges,
	laneCount,
	layoutCommits,
} from "./commitLayout.js";
export {
	type ClassOverrides,
	type CompoundVariant,
	cva,
	type VariantConfig,
	type VariantProps,
	type VariantSelection,
	type VariantShape,
} from "./cva.js";
export {
	type DiffFile,
	type DiffFileStatus,
	type DiffHunk,
	type DiffLayout,
	type DiffLine,
	type DiffOp,
	type DiffOptions,
	type DiffRow,
	type DiffRowsOptions,
	type DiffSegment,
	diffRows,
	diffSequences,
	diffTexts,
	diffWords,
	parseUnifiedDiff,
	splitLines,
} from "./diff.js";
export type { SnapPoint } from "./drawerSnap.js";
export { byId, resetIds, uid } from "./id.js";
export {
	allSizes,
	DEFAULT_RESOLUTIONS,
	defaultImageResolver,
	densitySrcSet,
	fitClass,
	formatFromSource,
	getImageResolver,
	type ImageFit,
	type ImageFormat,
	type ImageLayout,
	type ImagePosition,
	type ImageTransform,
	type ImageUrlResolver,
	imageSizes,
	imageSrcSet,
	imageUrl,
	imageWidths,
	LIMITED_RESOLUTIONS,
	layoutClasses,
	mimeType,
	positionClass,
	setImageEndpoint,
	setImageResolver,
} from "./image.js";
export { accessor, callHandler, type Reactive, read, readOr } from "./props.js";
export {
	encodeQr,
	type QrLevel,
	type QrMatrix,
	QrTextTooLongError,
} from "./qr.js";
