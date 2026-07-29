import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';
import '@livekit/components-styles';
import Nav from '../components/Nav';
import AuthGate from '../components/AuthGate';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata = {
  title: 'Moon Poker — chess.com for poker',
  description: 'Real-time multiplayer play-money poker where your rating is the stake. Live video tables, earnable powers, solo drills, and an AI review coach.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <Nav />
        <AuthGate>{children}</AuthGate>
      </body>
    </html>
  );
}
