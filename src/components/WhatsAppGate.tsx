"use client";

import { useCallback, useEffect, useRef } from "react";
import { GateModal } from "./GateModal";
import { ChallengeBanner } from "./ChallengeBanner";
import { ChannelList } from "./ChannelList";
import { ContinueButton } from "./ContinueButton";
import { NicknameForm } from "./NicknameForm";
import { ShareButton } from "./ShareButton";
import { useWhatsAppChannels } from "@/hooks/useWhatsAppChannel";
import { useNickname } from "@/hooks/useNickname";
import { useGateState } from "@/hooks/useGateState";
import { CHANNELS, TELEGRAM_CHANNEL } from "@/lib/constants";
import type { Channel } from "@/lib/constants";
import {
  getLocalDayKey,
  hasDailyUnlock,
  loadChannelStates,
  markDailyUnlock,
} from "@/lib/gate-storage";

interface WhatsAppGateProps {
  subjectName: string;
  subjectSlug: string;
  isOpen: boolean;
  onClose?: () => void;
  onUnlocked: (nickname: string) => void;
  challengeInfo?: {
    challenger: string;
    score: string;
  } | null;
}

const TELEGRAM_ATTEMPT_KEY = "jamb-quiz-telegram-attempted";

export function WhatsAppGate({
  subjectName,
  subjectSlug,
  isOpen,
  onClose,
  onUnlocked,
  challengeInfo,
}: WhatsAppGateProps) {
  // Hooks
  const { channels, allReady, joinChannel, resetAll } =
    useWhatsAppChannels(CHANNELS);
  const [nickname, setNickname, getFinalNickname] = useNickname();
  const { step, goToNickname, unlock, close, reset } = useGateState(onUnlocked, onClose);

  // Channel joins are scoped to the local calendar day. If midnight arrives
  // while the gate is open, the visitor must join both channels again.
  const channelsJoinedToday = useCallback(() => {
    const stored = loadChannelStates();
    return CHANNELS.every(
      (c) => stored[c.id] === "done" || stored[c.id] === "pending"
    );
  }, []);

  // The hidden Telegram link on the Continue button only needs to be used
  // once per local day. The first tap opens Telegram; coming back (or a second
  // tap if the browser blocked the new tab) unlocks the quiz.
  const telegramPendingRef = useRef(false);
  const telegramOpenedAtRef = useRef(0);
  const dailyBypassRef = useRef(false);

  const hasTelegramAttempt = useCallback(() => {
    try {
      return sessionStorage.getItem(TELEGRAM_ATTEMPT_KEY) === getLocalDayKey();
    } catch {
      return false;
    }
  }, []);

  const rememberTelegramAttempt = useCallback(() => {
    try {
      sessionStorage.setItem(TELEGRAM_ATTEMPT_KEY, getLocalDayKey());
    } catch {
      /* ignore private-mode storage errors */
    }
  }, []);

  const finishGate = useCallback(() => {
    if (!channelsJoinedToday()) {
      resetAll();
      reset();
      return;
    }
    // Returning visitors already have a nickname, so release the quiz straight
    // away. New visitors still get the nickname form before starting.
    const clean = nickname.trim();
    if (clean) {
      // Ensure older stored nicknames are mirrored to the shared key used by
      // the quiz, comments and weekly ranking.
      setNickname(clean);
      markDailyUnlock();
      unlock(clean);
    } else {
      goToNickname();
    }
  }, [
    channelsJoinedToday,
    resetAll,
    reset,
    nickname,
    setNickname,
    unlock,
    goToNickname,
  ]);

  // Reset step when gate opens (handles re-opening after successful unlock)
  useEffect(() => {
    if (!isOpen) {
      dailyBypassRef.current = false;
      return;
    }
    reset();
    telegramPendingRef.current = false;
  }, [isOpen, reset]);

  // If this browser already completed the gate today, skip the modal entirely
  // (defensive fallback for paths that open the gate directly).
  useEffect(() => {
    if (!isOpen || dailyBypassRef.current) return;
    if (!hasDailyUnlock()) return;
    dailyBypassRef.current = true;
    unlock(nickname.trim() || getFinalNickname());
  }, [isOpen, nickname, getFinalNickname, unlock]);

  // Complete the gate when the visitor comes back from the Telegram channel.
  useEffect(() => {
    const completeIfReturned = () => {
      if (document.visibilityState !== "visible" || !telegramPendingRef.current) {
        return;
      }
      // Ignore the blur/focus that happens while the new tab is opening.
      if (Date.now() - telegramOpenedAtRef.current < 1000) return;
      telegramPendingRef.current = false;
      finishGate();
    };

    document.addEventListener("visibilitychange", completeIfReturned);
    window.addEventListener("focus", completeIfReturned);
    window.addEventListener("pageshow", completeIfReturned);

    return () => {
      document.removeEventListener("visibilitychange", completeIfReturned);
      window.removeEventListener("focus", completeIfReturned);
      window.removeEventListener("pageshow", completeIfReturned);
    };
  }, [finishGate]);

  // Handlers
  const handleChannelClick = (channelId: Channel["id"]) => {
    joinChannel(channelId);
  };

  const handleContinue = () => {
    if (!allReady) return;
    if (!channelsJoinedToday()) {
      resetAll();
      reset();
      return;
    }
    setNickname(nickname || "");

    if (!hasTelegramAttempt()) {
      // First tap on the unlocked button follows the invisible Telegram link.
      rememberTelegramAttempt();
      telegramPendingRef.current = true;
      telegramOpenedAtRef.current = Date.now();
      try {
        window.open(TELEGRAM_CHANNEL.href, "_blank", "noopener,noreferrer");
      } catch {
        /* popup blocked — the next tap will unlock the quiz */
      }
      return;
    }

    // Already opened Telegram (or the popup was blocked): unlock now.
    telegramPendingRef.current = false;
    finishGate();
  };

  const handleStartQuiz = () => {
    if (!channelsJoinedToday()) {
      resetAll();
      reset();
      return;
    }
    const raw = nickname.trim();
    if (raw) setNickname(raw);
    markDailyUnlock();
    unlock(raw || getFinalNickname());
  };

  const handleClose = () => {
    telegramPendingRef.current = false;
    reset();
    close();
  };

  return (
    <>
      {/* Step 1: Channel Gate */}
      <GateModal isOpen={isOpen && step === "gate"} onClose={handleClose}>
        <div className="gate-icon">
          <i className="fab fa-whatsapp" style={{ color: "#25d366" }} aria-hidden="true" />
        </div>
        <h3>Join Both Channels to Unlock</h3>
        <ChallengeBanner challengeInfo={challengeInfo} />
        {!challengeInfo && (
          <p>
            You must join <strong>both</strong> WhatsApp channels before
            starting the <strong>{subjectName}</strong> quiz.
          </p>
        )}

        <ChannelList channels={channels} onJoin={handleChannelClick} />

        <ContinueButton
          disabled={!allReady}
          onClick={handleContinue}
          secretHref={TELEGRAM_CHANNEL.href}
        />

        <ShareButton subjectName={subjectName} subjectSlug={subjectSlug} />
      </GateModal>

      {/* Step 2: Nickname Entry */}
      <GateModal isOpen={isOpen && step === "nickname"} onClose={handleClose}>
        <NicknameForm
          initialValue={nickname}
          onSubmit={handleStartQuiz}
          onChange={setNickname}
          subjectName={subjectName}
        />
      </GateModal>
    </>
  );
}

export default WhatsAppGate;
