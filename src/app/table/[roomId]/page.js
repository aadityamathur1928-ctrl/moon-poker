'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import useSocket from '../../../lib/socket';
import useAuth from '../../../lib/auth';
import { getIdentity } from '../../../lib/identity';
import RedTable from '../../../components/table/RedTable';
import TableVideoProvider from '../../../components/table/TableVideo';
import SidePanel from '../../../components/table/SidePanel';
import GradeToast from '../../../components/table/GradeToast';
import { FORMAT_LABELS } from '../../../domain/constants';
import './table.css';

export default function TablePage() {
  const { roomId } = useParams();
  const router = useRouter();

  const connect = useSocket((s) => s.connect);
  const connected = useSocket((s) => s.connected);
  const joinRoom = useSocket((s) => s.joinRoom);
  const room = useSocket((s) => s.room);
  const game = useSocket((s) => s.game);
  const chat = useSocket((s) => s.chat);
  const you = useSocket((s) => s.you);
  const deadlineAt = useSocket((s) => s.deadlineAt);
  const turnSeconds = useSocket((s) => s.turnSeconds);
  const toast = useSocket((s) => s.toast);
  const send = useSocket((s) => s.send);
  const act = useSocket((s) => s.act);
  const usePower = useSocket((s) => s.usePower);
  const showCards = useSocket((s) => s.showCards);
  const powerAck = useSocket((s) => s.powerAck);
  const sendChat = useSocket((s) => s.sendChat);
  const takeSeat = useSocket((s) => s.takeSeat);
  const leaveSeatAction = useSocket((s) => s.leaveSeat);
  const leaveRoom = useSocket((s) => s.leaveRoom);
  const addBot = useSocket((s) => s.addBot);
  const sitOut = useSocket((s) => s.sitOut);
  const sitIn = useSocket((s) => s.sitIn);
  const rebuy = useSocket((s) => s.rebuy);

  const authUser = useAuth((s) => s.user);
  const heroCoins = authUser?.coinBalance ?? null;   // account coin balance (bank chip badge)

  const [joined, setJoined] = useState(false);
  const [spectating, setSpectating] = useState(false);
  const [sideOpen, setSideOpen] = useState(true);   // Chat/Buddy/Log slide-out

  useEffect(() => { connect(); }, [connect]);
  useEffect(() => {
    if (connected && roomId && !joined) { joinRoom(roomId, false); setJoined(true); }
  }, [connected, roomId, joined, joinRoom]);

  useEffect(() => () => { leaveRoom(); }, [leaveRoom]);

  const id = getIdentity();
  const inThisRoom = room?.id === roomId;
  const mySeat = inThisRoom ? (room.seats.find((s) => s.occupant?.userId === id.userId)?.index ?? null) : null;
  const seated = mySeat != null;
  const openSeat = inThisRoom ? room.seats.find((s) => !s.occupant) : null;
  const mySeatObj = mySeat != null ? room.seats.find((s) => s.index === mySeat) : null;
  const sittingOut = mySeatObj?.status === 'sitting-out' || (mySeatObj?.sitOutHands || 0) > 0;
  const sitOutHandsLeft = mySeatObj?.sitOutHands || 0;
  const isBusted = mySeatObj?.status === 'busted' || (mySeatObj && mySeatObj.occupant && mySeatObj.stack <= 0);
  const buyInsUsed = mySeatObj?.buyInsUsed || 0;
  const rated = room?.config?.rated;
  const avOn = room?.config?.av?.video || room?.config?.av?.audio;
  const buddyEnabled = room?.config?.buddy?.enabled;

  return (
    <div className="table-page">
      {/* Top bar */}
      <div className="table-topbar">
        <Link href="/" className="btn btn-ghost btn-sm" onClick={leaveRoom}>← Leave</Link>
        <div className="table-topbar__title">
          <span className={`badge ${rated ? 'badge-rated' : 'badge-casual'}`}><span className="dot" /> {rated ? 'Rated' : 'Casual'}</span>
          <b>{room?.name || 'Loading table…'}</b>
          {room && <span className="faint" style={{ fontSize: 13 }}>{FORMAT_LABELS[room.config?.format]} · {room.config?.variant?.smallBlind}/{room.config?.variant?.bigBlind}</span>}
        </div>
        <span className="spacer" />
        {inThisRoom && !seated && openSeat && (
          <button className="btn btn-green btn-sm" onClick={() => takeSeat(openSeat.index, room.config.buyIn.startingStack)}>Take seat</button>
        )}
        {inThisRoom && !seated && !openSeat && <span className="badge">Table full — spectating</span>}
        {inThisRoom && openSeat && (
          <button className="btn btn-ghost btn-sm" onClick={() => addBot('medium')}>+ Bot</button>
        )}
      </div>

      <div className={`table-layout table-layout--novideo ${sideOpen ? '' : 'table-layout--side-closed'}`}>
        {/* Center: the red live table. Video lives inside the seats (LiveKit),
            so one TableVideoProvider wraps the table and feeds every seat + the
            self-cam its participant's live track. */}
        <main className="table-main table-main--red">
          {!inThisRoom ? (
            <div className="table-loading">
              <div className="matching-spinner" style={{ margin: '0 auto 16px' }} />
              {connected ? 'Joining table…' : 'Connecting…'}
            </div>
          ) : (
            <TableVideoProvider roomId={roomId} enabled={avOn} audioOnly={!room?.config?.av?.video}>
              <RedTable
                game={game}
                room={room}
                youSeat={mySeat}
                deadlineAt={deadlineAt}
                turnSeconds={turnSeconds}
                onAct={act}
                onUsePower={usePower}
                onShowCards={showCards}
                powerAck={powerAck}
                heroCoins={heroCoins}
                onSitOut={sitOut}
                onSitIn={sitIn}
                sittingOut={sittingOut}
                sitOutHandsLeft={sitOutHandsLeft}
                onLeaveRoom={() => { leaveRoom(); router.push('/'); }}
                onLeaveSeat={leaveSeatAction}
                onOpenSettings={() => setSideOpen((v) => !v)}
                onRebuy={rebuy}
                isBusted={isBusted}
                buyInsUsed={buyInsUsed}
              />
            </TableVideoProvider>
          )}
        </main>

        {/* Right: chat + buddy + log — slides open/closed via the tab button */}
        <aside className="table-side">
          <button
            className="side-toggle"
            onClick={() => setSideOpen((v) => !v)}
            aria-label={sideOpen ? 'Hide chat panel' : 'Show chat panel'}
            title={sideOpen ? 'Hide' : 'Chat'}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {sideOpen ? <path d="m9 18 6-6-6-6" /> : <path d="m15 18-6-6 6-6" />}
            </svg>
          </button>
          <div className="table-side__body">
            <SidePanel chat={chat} onSend={sendChat} game={game} youSeat={mySeat} rated={rated} buddyEnabled={buddyEnabled} />
          </div>
        </aside>
      </div>

      <GradeToast />
      {toast && <div className="mp-toast">{toast}</div>}
    </div>
  );
}
