import { memberLabel } from '../../shared/member-label';
import type { CircleState, Member } from '../../shared/types';

export interface PaletteRecipient {
	/** Unique across channels: someone in two channels is two targets. */
	id: string;
	label: string;
	circleCode: string;
	isEveryone: boolean;
	memberId?: string;
	member?: Member;
}

export function buildPaletteRecipients(circles: CircleState[], selfMemberId?: string): PaletteRecipient[] {
	return circles.flatMap((circle) => [
		{ id: `${circle.code}/*`, label: 'Everyone', circleCode: circle.code, isEveryone: true },
		...circle.members
			.filter((member) => !selfMemberId || member.memberId !== selfMemberId)
			.map((member) => ({
				id: `${circle.code}/${member.memberId}`,
				label: memberLabel(member),
				circleCode: circle.code,
				isEveryone: false,
				memberId: member.memberId,
				member,
			})),
	]);
}
