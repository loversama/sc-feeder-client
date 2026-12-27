//! meshoptimizer's own library, called as its JavaScript package calls it.

use meshopt::ffi;
use std::ptr::null_mut;

pub fn simplify(indices: &[u32], positions: &[f32], target: usize, error: f32, options: u32) -> Vec<u32> {
    let mut out = vec![0u32; indices.len()];
    // SAFETY: `out` holds as many indices as go in, and every index names a position
    let n = unsafe {
        ffi::meshopt_simplify(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), positions.len() / 3, 12, target, error, options, null_mut())
    };
    out.truncate(n);
    out
}

/// Thinned so that neither the shape nor the picture moves too far. `spots` holds each corner's two picture spots;
/// `weight` is how much of a metre one whole picture of error counts. Corners in one place with different spots are a
/// seam that may be thinned across (meshoptimizer's "permissive"), where a single welded corner would smear the picture.
/// The error is in metres; small loose parts go.
pub fn simplify_pictures(indices: &[u32], positions: &[f32], spots: &[f32], weight: f32, error: f32) -> Vec<u32> {
    let mut out = vec![0u32; indices.len()];
    let weights = [weight, weight];
    // SAFETY: two spots for every position, no corner locked; ErrorAbsolute and Prune (Permissive tears holes into roofs and walls)
    let n = unsafe {
        ffi::meshopt_simplifyWithAttributes(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), positions.len() / 3, 12,
            spots.as_ptr(), 8, weights.as_ptr(), 2, std::ptr::null(), 0, error, 4 | 8, null_mut())
    };
    out.truncate(n);
    out
}

pub fn simplify_sloppy(indices: &[u32], positions: &[f32], target: usize, error: f32) -> Vec<u32> {
    let mut out = vec![0u32; indices.len()];
    // SAFETY: as above; no corner is locked
    let n = unsafe {
        ffi::meshopt_simplifySloppy(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), positions.len() / 3, 12, std::ptr::null(), target, error, null_mut())
    };
    out.truncate(n);
    out
}

/// Thinned with corners that may not move, the error in metres.
pub fn simplify_locked(indices: &[u32], positions: &[f32], lock: &[u8], error: f32) -> Vec<u32> {
    let mut out = vec![0u32; indices.len()];
    let none = vec![0f32; positions.len() / 3];
    let weight = [0f32];
    // SAFETY: one attribute of weight nothing and one lock byte for every position
    let n = unsafe {
        ffi::meshopt_simplifyWithAttributes(out.as_mut_ptr(), indices.as_ptr(), indices.len(), positions.as_ptr(), positions.len() / 3, 12,
            none.as_ptr(), 4, weight.as_ptr(), 1, lock.as_ptr(), 0, error, 4, null_mut())
    };
    out.truncate(n);
    out
}

/// The order that draws fastest and packs smallest: indices rewritten in place; returns where each vertex goes (all
/// ones: not used) and how many stay.
pub fn reorder(indices: &mut [u32]) -> (Vec<u32>, usize) {
    let vertices = indices.iter().max().map_or(1, |&m| m as usize + 1);
    let mut remap = vec![0u32; vertices];
    // SAFETY: every index is under `vertices`, and `remap` holds that many
    let unique = unsafe {
        ffi::meshopt_optimizeVertexCacheStrip(indices.as_mut_ptr(), indices.as_ptr(), indices.len(), vertices);
        ffi::meshopt_optimizeVertexFetchRemap(remap.as_mut_ptr(), indices.as_ptr(), indices.len(), vertices)
    };
    for i in indices.iter_mut() {
        *i = remap[*i as usize];
    }
    (remap, unique)
}

pub fn encode_vertices(bytes: &[u8], count: usize, stride: usize) -> Vec<u8> {
    // SAFETY: `bytes` holds `count` vertices of `stride`; the buffer is as large as the library asks
    unsafe {
        ffi::meshopt_encodeVertexVersion(1);
        let mut out = vec![0u8; ffi::meshopt_encodeVertexBufferBound(count, stride)];
        let n = ffi::meshopt_encodeVertexBuffer(out.as_mut_ptr(), out.len(), bytes.as_ptr().cast(), count, stride);
        out.truncate(n);
        out
    }
}

pub fn encode_indices(indices: &[u32]) -> Vec<u8> {
    let vertices = indices.iter().max().map_or(1, |&m| m as usize + 1);
    // SAFETY: whole triangles, every index under `vertices`
    unsafe {
        ffi::meshopt_encodeIndexVersion(1);
        let mut out = vec![0u8; ffi::meshopt_encodeIndexBufferBound(indices.len(), vertices)];
        let n = ffi::meshopt_encodeIndexBuffer(out.as_mut_ptr(), out.len(), indices.as_ptr(), indices.len());
        out.truncate(n);
        out
    }
}
