// SPDX-License-Identifier: AGPL-3.0-or-later

// Quick-trigger cartwall below the two decks on the On air page: shows
// tracks from the station's FX categories and user-pinned FX/jingle/promo slots.

import { useQuery } from "@tanstack/react-query";
import { type CSSProperties, useEffect, useState } from "react";
import { type TrackSummary, api, query, unwrap } from "../api";
import { duration, trackName } from "../lib/format";
import { Link } from "../lib/router";
import { useStation } from "../lib/station";
import { useStationCategories } from "../pages/Clocks";
import { TrackSearch } from "./TrackSearch";
import { Card, Icon, Modal } from "./ui";

const TAB_STORAGE_KEY = "heron.cartwall.tab";

export interface CartSlot {
  track: TrackSummary;
  label?: string | undefined;
  color?: string | undefined;
}

function pinnedStorageKey(stationId: number): string {
  return `heron.cartwall.slots.${stationId}`;
}

function legacyPinnedKey(stationId: number): string {
  return `heron.cartwall.pinned.${stationId}`;
}

function loadSlots(stationId: number): CartSlot[] {
  try {
    const raw = localStorage.getItem(pinnedStorageKey(stationId));
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
    const legacyRaw = localStorage.getItem(legacyPinnedKey(stationId));
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (Array.isArray(legacy)) {
        return legacy.map((track: TrackSummary) => ({ track }));
      }
    }
    return [];
  } catch {
    return [];
  }
}

function saveSlots(stationId: number, slots: CartSlot[]): void {
  try {
    localStorage.setItem(pinnedStorageKey(stationId), JSON.stringify(slots));
  } catch {
    // Ignore blocked storage.
  }
}

function loadStoredTab(): number | "pinned" | null {
  try {
    const raw = localStorage.getItem(TAB_STORAGE_KEY);
    if (raw === "pinned") return "pinned";
    const id = Number(raw);
    return id > 0 ? id : null;
  } catch {
    return null;
  }
}

export function Cartwall({
  canOperate,
  activeTrackId,
  playingPending,
  onPlay,
  onStop,
}: Readonly<{
  canOperate: boolean;
  activeTrackId: number | null;
  playingPending: boolean;
  onPlay: (trackId: number) => void;
  onStop: () => void;
}>) {
  const stationId = useStation() ?? 1;
  const categories = useStationCategories();
  const fxCategories = categories.data?.filter((c) => c.fx_player) ?? [];

  const [chosenTab, setChosenTab] = useState<number | "pinned" | null>(loadStoredTab);
  const [slots, setSlots] = useState<CartSlot[]>(() => loadSlots(stationId));
  const [pickerState, setPickerState] = useState<{ open: boolean; replaceIndex: number | null }>({
    open: false,
    replaceIndex: null,
  });
  const [pickerCatId, setPickerCatId] = useState<number | "all" | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editColor, setEditColor] = useState("");

  useEffect(() => {
    setSlots(loadSlots(stationId));
  }, [stationId]);

  const tab: number | "pinned" =
    chosenTab === "pinned" || (chosenTab !== null && fxCategories.some((c) => c.id === chosenTab))
      ? chosenTab
      : (fxCategories[0]?.id ?? "pinned");

  const chooseTab = (value: number | "pinned") => {
    setChosenTab(value);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, String(value));
    } catch {
      // Ignore blocked storage.
    }
  };

  const currentCategory = typeof tab === "number" ? fxCategories.find((c) => c.id === tab) : undefined;

  const categoryTracks = useQuery({
    queryKey: ["cartwall", "tracks", currentCategory?.id],
    enabled: Boolean(currentCategory),
    queryFn: ({ signal }) =>
      unwrap(
        api.GET("/api/v1/tracks", {
          params: {
            query: query({
              category_id: currentCategory?.id,
              filter: "playable" as const,
              sort: "title" as const,
              limit: 48,
            }),
          },
          signal,
        }),
      ),
  });

  const displaySlots: CartSlot[] =
    tab === "pinned"
      ? slots
      : (categoryTracks.data?.items ?? []).map((track) => ({
          track,
          color: currentCategory?.color ?? undefined,
        }));

  const updateSlots = (next: CartSlot[]) => {
    setSlots(next);
    saveSlots(stationId, next);
  };

  const openAddModal = () => {
    setPickerCatId(fxCategories[0]?.id ?? "all");
    setPickerState({ open: true, replaceIndex: null });
  };

  const openReplaceModal = (index: number) => {
    setPickerCatId(fxCategories[0]?.id ?? "all");
    setPickerState({ open: true, replaceIndex: index });
  };

  const handlePickTrack = (track: TrackSummary) => {
    const pickedColor =
      typeof pickerCatId === "number"
        ? (fxCategories.find((c) => c.id === pickerCatId)?.color ?? undefined)
        : undefined;

    if (pickerState.replaceIndex !== null) {
      const idx = pickerState.replaceIndex;
      const prev = slots[idx];
      const next = slots.map((item, i) =>
        i === idx ? { track, label: undefined, color: prev?.color ?? pickedColor } : item,
      );
      updateSlots(next);
      setPickerState({ open: false, replaceIndex: null });
      return;
    }

    if (!slots.some((s) => s.track.id === track.id)) {
      updateSlots([...slots, { track, color: pickedColor }]);
    }
    chooseTab("pinned");
  };

  const removeSlot = (index: number) => {
    updateSlots(slots.filter((_, i) => i !== index));
  };

  const openEditSlot = (index: number) => {
    const slot = slots[index];
    if (!slot) return;
    setEditingIndex(index);
    setEditLabel(slot.label ?? trackName(slot.track));
    setEditColor(slot.color ?? "#b07a00");
  };

  const saveEditSlot = () => {
    if (editingIndex === null) return;
    const trimmed = editLabel.trim();
    const next = slots.map((item, i) =>
      i === editingIndex
        ? {
            ...item,
            label: trimmed && trimmed !== trackName(item.track) ? trimmed : undefined,
            color: editColor || undefined,
          }
        : item,
    );
    updateSlots(next);
    setEditingIndex(null);
  };

  const pinFromCategory = (track: TrackSummary) => {
    if (!slots.some((s) => s.track.id === track.id)) {
      updateSlots([...slots, { track, color: currentCategory?.color ?? undefined }]);
    }
    chooseTab("pinned");
  };

  const triggerPad = (trackId: number) => {
    if (!canOperate || playingPending) return;
    if (activeTrackId === trackId) {
      onStop();
    } else {
      onPlay(trackId);
    }
  };

  // Keyboard shortcuts 1..9 when no input/textarea is focused.
  useEffect(() => {
    if (!canOperate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const n = Number(e.key);
      if (n >= 1 && n <= 9) {
        const slot = displaySlots[n - 1];
        if (slot) {
          e.preventDefault();
          triggerPad(slot.track.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const activePickerCategoryId =
    typeof pickerCatId === "number" && fxCategories.some((c) => c.id === pickerCatId)
      ? pickerCatId
      : pickerCatId === "all"
        ? undefined
        : fxCategories[0]?.id;

  return (
    <>
      <Card
        title="Cartwall"
        actions={
          <div className="row" style={{ gap: "0.4rem" }}>
            {canOperate && activeTrackId !== null && (
              <button type="button" className="btn small" onClick={onStop}>
                <Icon name="stop" size={14} /> Detener FX
              </button>
            )}
            {canOperate && (
              <button type="button" className="btn small" onClick={openAddModal}>
                + Agregar pisador / FX
              </button>
            )}
          </div>
        }
      >
        <div className="stack" style={{ gap: "0.75rem" }}>
          <div className="tabs" role="tablist" aria-label="Cartwall">
            {fxCategories.map((category) => (
              <button
                key={category.id}
                type="button"
                role="tab"
                aria-selected={tab === category.id}
                onClick={() => chooseTab(category.id)}
              >
                <span className="row" style={{ flexWrap: "nowrap" }}>
                  <span className="swatch" style={{ background: category.color ?? undefined }} />
                  {category.name}
                </span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={tab === "pinned"}
              onClick={() => chooseTab("pinned")}
            >
              Fijados ({slots.length})
            </button>
          </div>

          {tab !== "pinned" && categoryTracks.isPending && (
            <p className="muted small" style={{ margin: 0 }}>Cargando pistas…</p>
          )}

          {displaySlots.length === 0 && !(tab !== "pinned" && categoryTracks.isPending) && (
            <p className="muted small" style={{ margin: 0 }}>
              {tab === "pinned" ? (
                <>
                  No hay botones fijados todavía. Pulsa <strong>+ Agregar pisador / FX</strong> para crear tus botones personalizados.
                </>
              ) : (
                <>
                  No hay pistas en esta categoría FX. Agrégalas en <Link to="/library">Biblioteca</Link>.
                </>
              )}
            </p>
          )}

          {displaySlots.length > 0 && (
            <div className="cartwall-grid">
              {displaySlots.map((slot, idx) => {
                const track = slot.track;
                const isPlaying = activeTrackId === track.id;
                const hotkey = idx < 9 ? idx + 1 : null;
                const title = slot.label ?? trackName(track);
                const padColor = slot.color ?? currentCategory?.color ?? "var(--fx)";

                return (
                  <div
                    key={`${tab}-${track.id}-${idx}`}
                    className={`cartwall-pad${isPlaying ? " is-playing" : ""}`}
                    style={{ "--pad-color": padColor } as CSSProperties}
                  >
                    <button
                      type="button"
                      className="cartwall-pad-btn"
                      disabled={!canOperate || playingPending}
                      onClick={() => triggerPad(track.id)}
                      title={trackName(track)}
                    >
                      <span className="cartwall-pad-top">
                        {hotkey !== null ? <span className="cartwall-hotkey">{hotkey}</span> : <span />}
                        <span className="cartwall-dur mono small">{duration(track.duration_ms)}</span>
                      </span>
                      <span className="cartwall-title">{title}</span>
                      {isPlaying && (
                        <span className="cartwall-playing-badge">
                          <Icon name="stop" size={11} /> Al aire
                        </span>
                      )}
                    </button>

                    {canOperate && tab === "pinned" && (
                      <div className="cartwall-pad-actions">
                        <button
                          type="button"
                          className="cartwall-action-btn"
                          title="Editar nombre o color"
                          aria-label="Editar botón"
                          onClick={() => openEditSlot(idx)}
                        >
                          ✎
                        </button>
                        <button
                          type="button"
                          className="cartwall-action-btn"
                          title="Reemplazar por otro pisador / FX"
                          aria-label="Reemplazar pista"
                          onClick={() => openReplaceModal(idx)}
                        >
                          ↻
                        </button>
                        <button
                          type="button"
                          className="cartwall-action-btn is-danger"
                          title="Quitar botón"
                          aria-label="Quitar del Cartwall"
                          onClick={() => removeSlot(idx)}
                        >
                          ×
                        </button>
                      </div>
                    )}

                    {canOperate && tab !== "pinned" && (
                      <div className="cartwall-pad-actions">
                        <button
                          type="button"
                          className="cartwall-action-btn"
                          title="Fijar en mis botones (Fijados)"
                          aria-label="Fijar en Fijados"
                          onClick={() => pinFromCategory(track)}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Modal
        title={pickerState.replaceIndex !== null ? "Reemplazar botón por otro pisador / FX" : "Agregar pisador, promo o FX al Cartwall"}
        open={pickerState.open}
        onClose={() => setPickerState({ open: false, replaceIndex: null })}
      >
        <div className="stack" style={{ gap: "0.75rem" }}>
          {fxCategories.length > 0 ? (
            <div className="tabs" role="tablist" aria-label="Categorías FX">
              {fxCategories.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={activePickerCategoryId === category.id}
                  onClick={() => setPickerCatId(category.id)}
                >
                  <span className="row" style={{ flexWrap: "nowrap" }}>
                    <span className="swatch" style={{ background: category.color ?? undefined }} />
                    {category.name}
                  </span>
                </button>
              ))}
              <button
                type="button"
                role="tab"
                aria-selected={activePickerCategoryId === undefined}
                onClick={() => setPickerCatId("all")}
              >
                Toda la biblioteca
              </button>
            </div>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              No tienes categorías marcadas para <strong>Reproductor FX</strong> todavía. Marca tus categorías de pisadores, promos o FX en{" "}
              <Link to="/categories">Categorías</Link> para filtrarlas aquí automáticamente.
            </p>
          )}

          <TrackSearch
            categoryId={activePickerCategoryId}
            limit={25}
            placeholder={
              activePickerCategoryId
                ? `Buscar en ${fxCategories.find((c) => c.id === activePickerCategoryId)?.name ?? "categoría FX"}…`
                : "Buscar pisador, promo o efecto…"
            }
            renderActions={(track) => {
              const alreadyPinned = pickerState.replaceIndex === null && slots.some((s) => s.track.id === track.id);
              return (
                <button
                  type="button"
                  className={`btn small${alreadyPinned ? "" : " primary"}`}
                  disabled={alreadyPinned}
                  onClick={() => handlePickTrack(track)}
                >
                  {pickerState.replaceIndex !== null
                    ? "Reemplazar"
                    : alreadyPinned
                      ? "Agregado"
                      : "Fijar"}
                </button>
              );
            }}
          />
        </div>
      </Modal>

      <Modal
        title="Editar botón del Cartwall"
        open={editingIndex !== null}
        onClose={() => setEditingIndex(null)}
      >
        {editingIndex !== null && slots[editingIndex] && (
          <div className="stack" style={{ gap: "0.75rem" }}>
            <p className="muted small" style={{ margin: 0 }}>
              Archivo actual: <strong>{trackName(slots[editingIndex].track)}</strong>
            </p>
            <label className="stack" style={{ gap: "0.25rem" }}>
              <span className="small">Etiqueta del botón</span>
              <input
                type="text"
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                placeholder={trackName(slots[editingIndex].track)}
              />
            </label>
            <label className="row" style={{ gap: "0.6rem", alignItems: "center" }}>
              <span className="small">Color del botón</span>
              <input
                type="color"
                value={editColor}
                onChange={(e) => setEditColor(e.target.value)}
              />
            </label>
            <div className="row" style={{ justifyContent: "space-between", marginTop: "0.4rem" }}>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  const idx = editingIndex;
                  setEditingIndex(null);
                  openReplaceModal(idx);
                }}
              >
                ↻ Cambiar archivo
              </button>
              <div className="row" style={{ gap: "0.4rem" }}>
                <button type="button" className="btn small" onClick={() => setEditingIndex(null)}>
                  Cancelar
                </button>
                <button type="button" className="btn small primary" onClick={saveEditSlot}>
                  Guardar
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
