# Munkel Domain Context

Munkel is an ephemeral, end-to-end encrypted messaging system for small groups of friends whose incoming messages surface briefly at the top edge of the screen without persistent chat logs or user accounts.

## Language

### Channels & Identity

**Channel**:
A shared, ephemeral conversation space formed on demand by participants who hold the same Channel Code.
_Avoid_: Circle, Group, Room

**Channel Code**:
A spoken-friendly shared secret phrase (such as two English words and a two-digit number) from which participants derive a channel's network identifier and encryption key locally on their device.
_Avoid_: Invite code, Password, Room key

**Counterpart**:
The other participant in a conversation—specifically the sender of an incoming message or the intended recipient when replying to one's own Direct Message.
_Avoid_: Target, Peer, Recipient

**Presence**:
A participant's self-reported availability state (`Online`, `Do Not Disturb`, or `Away`), derived automatically from keyboard/display inactivity and used locally to decide whether incoming messages pop open or arrive silently.
_Avoid_: Online indicator, Activity status

### Messaging & Ephemerality

**Message**:
An ephemeral communication—either text or an Image Album—encrypted on the sender's device before transit and retained only in the receiver's short-lived memory.
_Avoid_: Chat, Frame, Payload

**Broadcast**:
A Message sent to every currently connected member of a Channel.
_Avoid_: Public message, All-message

**Direct Message**:
A Message addressed to one specific member of a Channel so the Relay delivers it only to that member, while still sharing the Channel's symmetric encryption key.
_Avoid_: Whisper, Private chat

**Own-Message Echo**:
A local rendering of a participant's own outbound Message in their own Notch and Ephemeral History, created on-device because the Relay never loops outbound messages back to the sender.
_Avoid_: Self-reply, Server echo

**Ephemeral History**:
The rolling 60-second in-memory buffer of recently received or echoed Messages, ordered newest-first by send time and never written to disk.
_Avoid_: Chat log, Archive, Transcript

**Image Album**:
A batch of up to eight images sent together with an optional shared caption, carrying tiny inline previews inside the Message and full-resolution ciphertext stored transiently in the Blob Store.
_Avoid_: Gallery, Attachment list

### Surfaces & Presentation

**Notch**:
The unobtrusive top-center floating surface where incoming Messages briefly appear, decay to a compact peek sliver with a countdown ring, retract to a minimal tab, and reopen on hover to reveal Ephemeral History and inline reply.
_Avoid_: Toast, Banner, Notification window

**Podium**:
The single active Message currently featured at the top of the Notch and driving its visibility lifecycle, which cannot be displaced by an older late-arriving Message or a silent Own-Message Echo.
_Avoid_: Hero card, Top slot, Active message

**Unread Anchor**:
The visual indicator shown in the retracted Notch when a Message has aged out of view before the participant hovered over it or opened a reply.
_Avoid_: Badge, Unread counter, Notification dot

**Hover Quick-Look**:
A centered, full-screen-area dimmed preview card displayed when the pointer lingers over an image thumbnail in the Notch, sized within the display work area without stealing click-through from thumbnails underneath.
_Avoid_: Lightbox, Fullscreen viewer

**Quick-Send Palette**:
A globally triggered spotlight-style overlay for rapidly picking a Channel or member and sending a text Message or Image Album without opening the Tray Menu.
_Avoid_: Command menu, Spotlight modal

**Tray Menu**:
The system-tray anchored popover where participants join or leave Channels, browse members and Presence, send Messages, manage GitHub profile import, and configure local preferences.
_Avoid_: Popover, Settings window, Control panel

**Capture Exclusion**:
The OS-level window protection applied to every Munkel surface that displays Message content or Channel Codes so it remains visible on the physical monitor while staying hidden from screenshots and screen shares.
_Avoid_: Privacy mode, Hidden window

### Infrastructure & Local Control

**Relay**:
The stateless routing service that forwards opaque encrypted messages between live Channel connections and tracks online membership without storing message history or holding keys.
_Avoid_: Message server, Broker, Database

**Blob Store**:
The short-lived (~66-second) object store co-located with the Relay that holds full-resolution encrypted image bytes until fetched once or swept on expiration.
_Avoid_: Media CDN, File server, Image cache

**Control Pipe**:
The user-private local inter-process channel through which the command-line tool queries joined Channels and submits outbound Messages to the running desktop client.
_Avoid_: CLI socket, Admin port, RPC channel
