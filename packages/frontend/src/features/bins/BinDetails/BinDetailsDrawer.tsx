import Drawer from "../../../components/Drawer/Drawer";
import Badge from "../../../components/Badge/Badge";
import Button from "../../../components/Button/Button";
import { UI_TEXT, type BinDetailsState } from "../../../utils";

import "./BinDetailsDrawer.css";
import { ThumbsDown, ThumbsUp } from "lucide-react";

export interface BinDetailsDrawerProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  state: BinDetailsState;
  distance: number | null;
  onRetry: () => void;
  upvote: () => void;
  downvote: () => void;
}

export function BinDetailsDrawer(props: BinDetailsDrawerProps) {
  return (
    <Drawer
      placement="bottom"
      open={props.isOpen}
      onOpenChange={props.onOpenChange}
      title=""
    >
      {/* Loading state: loading text while request is in flight */}
      {props.state.status === "loading" && (
        <div className="detail-drawer--loading">
          <h2>{UI_TEXT.common.loading}</h2>
        </div>
      )}
      {/* Error state: message + Retry button calling props.onRetry */}
      {props.state.status === "error" && (
        <div className="detail-drawer--error">
          <div className="detail-drawer--error-text">
            {props.state.errorMessage}
          </div>
          <Button onClick={props.onRetry}>{UI_TEXT.common.retry}</Button>
        </div>
      )}
      {props.state.status === "ok" && (
        <>
          {/* Fallback placeholders for any entry in state.missingSections */}
          {(props.state.sectionStatus.reporting !== "ok" ||
            props.state.sectionStatus.review !== "ok") && (
            <div className="detail-drawer--partial-alert">
              {UI_TEXT.details.partialAlert}
            </div>
          )}
          {/* OK / partial state: reporting section (username, type,
          frontend-computed distance) */}
          {props.state.sectionStatus.reporting !== "missing" && (
            <div className="detail-drawer--reporting">
              <h2 className="detail-drawer--reporting-type">
                {UI_TEXT.details.typeLabel}: <b>{props.state.data.type}</b>
              </h2>
              <h2 className="detail-drawer--reporting-user">
                {UI_TEXT.details.reportingUser}{" "}
                <b>{props.state.data.reportingUser}</b>
              </h2>
              <h2 className="detail-drawer--reporting-distance">
                {UI_TEXT.details.distance}: <b>{props.distance} m</b>
              </h2>
              <h2 className="detail-drawer--reporting-position">
                {UI_TEXT.details.position}:{" "}
                <b>
                  {props.state.data.position.latitude}°{" "}
                  {props.state.data.position.longitude}°
                </b>
              </h2>
            </div>
          )}
          {/* OK / partial state: review section (reviewer, state, last review
          timestamp, reliable Badge) */}
          {props.state.sectionStatus.review !== "missing" && (
            <div className="detail-drawer--review">
              <div className="detail-drawer--review-infos">
                <h2>{UI_TEXT.details.reviewingUser}</h2>
                <b className="detail-drawer--review-user">
                  {props.state.data.reviewingUser ?? "User missing"}
                </b>
                <h3 className="detail-drawer--review-user">
                  {UI_TEXT.details.lastUpdatedAt}{" "}
                  <b>
                    {props.state.data.lastReviewedAt?.toDateString() ?? "-"}
                  </b>
                </h3>
              </div>
              <div className="detail-drawer--review-state">
                <Badge className="detail-drawer--badge" variant="tag">
                  {props.state.data.state ?? "-"}
                </Badge>
                <div className="detail-drawer--votes">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="up"
                    onClick={props.upvote}
                  >
                    <ThumbsUp />
                  </Button>
                  <h2 className="detail-drawer--reliable">
                    {props.state.data.reliable
                      ? UI_TEXT.details.reliable
                      : UI_TEXT.details.unreliable}
                  </h2>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="down"
                    onClick={props.downvote}
                  >
                    <ThumbsDown />
                  </Button>
                </div>
              </div>
            </div>
          )}
          {/* Add review button, save button */}
          <Button variant="primary">{UI_TEXT.details.reviewButton}</Button>
        </>
      )}
    </Drawer>
  );
}
