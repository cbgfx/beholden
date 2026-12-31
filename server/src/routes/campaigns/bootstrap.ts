import type { Express, Request } from "express";
import type { ServerContext } from "../../server/context.js";
import { toNoteSummaryDto } from "../../lib/apiCollections.js";
import { requireCampaignExists, requireParam } from "../../lib/routeHelpers.js";
import {
  ADVENTURE_COLS,
  CAMPAIGN_CHARACTER_COLS,
  INPC_VIEW_COLS,
  rowToAdventure,
  rowToCampaignCharacter,
  rowToINpc,
} from "../../lib/db.js";
import { readBoardColumns } from "../campaignNotes.js";
import { readTreasureList } from "../treasure/list.js";
import { toCampaignCharacterDto } from "../../lib/apiActors.js";
import { withAbsoluteImageUrl } from "../../lib/routeImageUrl.js";
import { dmOrAdmin } from "../../middleware/campaignAuth.js";

function readPlayers(ctx: ServerContext, req: Request, campaignId: string) {
  const rows = ctx.db.prepare(`
    SELECT p.${CAMPAIGN_CHARACTER_COLS.split(", ").join(", p.")},
           json_extract(uc.character_data_json, '$.concentrationSpell') AS concentration_spell
    FROM player_rows p
    LEFT JOIN user_characters uc ON uc.id = p.character_id
    WHERE p.campaign_id = ?
  `).all(campaignId) as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const dto = toCampaignCharacterDto(rowToCampaignCharacter(row));
    if (
      typeof row.concentration_spell === "string"
      && row.concentration_spell
      && dto.live.conditions.some((condition) => condition.key === "concentration")
    ) {
      dto.live.concentrationSpell = row.concentration_spell;
    }
    return withAbsoluteImageUrl(req, dto);
  });
}

function readNoteSummaries(ctx: ServerContext, campaignId: string) {
  const rows = ctx.db.prepare(`
    SELECT id, campaign_id, NULL AS adventure_id,
           note_display_title(title, text) AS title, title AS raw_title, done, board_column_id, sort, updated_at
    FROM notes
    WHERE campaign_id = ? AND adventure_id IS NULL
    ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC
  `).all(campaignId) as Array<Record<string, unknown>>;
  return rows.map(toNoteSummaryDto);
}

export function registerCampaignBootstrapRoute(app: Express, ctx: ServerContext) {
  app.get("/api/campaigns/:campaignId/bootstrap", dmOrAdmin(ctx.db), (req, res) => {
    const campaignId = requireParam(req, res, "campaignId");
    if (!campaignId) return;
    if (!requireCampaignExists(ctx.db, campaignId, res)) return;

    const adventures = ctx.db.prepare(`
      SELECT ${ADVENTURE_COLS}
      FROM adventures
      WHERE campaign_id = ?
      ORDER BY COALESCE(sort, 9999) ASC, updated_at DESC
    `).all(campaignId) as Array<Record<string, unknown>>;
    const inpcs = ctx.db.prepare(`
      SELECT ${INPC_VIEW_COLS}
      FROM inpcs
      WHERE campaign_id = ?
    `).all(campaignId) as Array<Record<string, unknown>>;

    res.json({
      adventures: adventures.map(rowToAdventure),
      players: readPlayers(ctx, req, campaignId),
      inpcs: inpcs.map(rowToINpc),
      notes: readNoteSummaries(ctx, campaignId),
      boardColumns: readBoardColumns(ctx.db, campaignId),
      treasure: readTreasureList(ctx.db, "campaign", campaignId),
    });
  });
}
