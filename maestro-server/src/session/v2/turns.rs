//! When a turn starts and ends.
//!
//! In v1 the answer to `session/prompt` ends the turn. In v2 that answer only says the message was
//! taken in, which for a prompt sent while the agent works can be much later, and the agent's state
//! says when it works. It may also start working with no prompt at all.

/// Who started the turn that is open.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Turn {
    Prompted,
    /// The agent went to work by itself, after a background task of its finished for example. Never
    /// moves a task on: no prompt of ours was answered.
    SelfStarted,
}

#[derive(Default)]
pub(super) struct Turns {
    open: Option<Turn>,
    /// Prompts sent that the agent has neither taken in nor refused.
    unanswered: usize,
    /// The agent's last state was `running` or `requires_action`.
    working: bool,
}

// ponytail: a prompt answered just before the idle of the turn it was sent into ends with that
// turn, and the work on it then looks self-started. The agent's `user_message` and the answer carry
// the same message id, which could tell the two apart if it shows up in practice.
impl Turns {
    pub fn prompted(&mut self) {
        self.open = Some(Turn::Prompted);
        self.unanswered += 1;
    }

    /// The agent took a prompt in.
    pub fn taken(&mut self) {
        self.unanswered = self.unanswered.saturating_sub(1);
    }

    /// The agent refused a prompt. Gives the turn that ends with it, if one does.
    pub fn refused(&mut self) -> Option<Turn> {
        self.taken();
        if self.can_cancel() {
            return None;
        }
        self.open.take()
    }

    /// Whether this starts a turn of the agent's own.
    pub fn works(&mut self) -> bool {
        self.working = true;
        if self.open.is_some() {
            return false;
        }
        self.open = Some(Turn::SelfStarted);
        true
    }

    /// Gives the turn that ends. None does when the agent was not working, since an agent may repeat
    /// its state, nor while a prompt waits to be taken in, which is what it does next.
    pub fn idles(&mut self) -> Option<Turn> {
        let worked = std::mem::take(&mut self.working);
        if !worked || self.unanswered > 0 {
            return None;
        }
        self.open.take()
    }

    /// Whether the agent has anything to cancel, and so will say when it stopped.
    pub fn can_cancel(&self) -> bool {
        self.working || self.unanswered > 0
    }

    /// Ends the turn without the agent.
    pub fn abandon(&mut self) -> Option<Turn> {
        std::mem::take(self).open
    }

    pub fn is_open(&self) -> bool {
        self.open.is_some()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_prompt_s_turn_ends_when_the_agent_idles_after_working() {
        let mut turns = Turns::default();
        turns.prompted();
        assert_eq!(turns.idles(), None, "a repeated idle from before the work");
        turns.taken();
        assert_eq!(turns.idles(), None, "taking the prompt in is not work yet");
        assert!(!turns.works());
        assert!(!turns.works(), "waiting on the user, then running again");
        assert_eq!(turns.idles(), Some(Turn::Prompted));
        assert!(!turns.is_open());
        assert_eq!(turns.idles(), None, "a repeat is not another end");
    }

    #[test]
    fn a_prompt_sent_into_a_turn_keeps_it_open_until_its_own_work_is_done() {
        // Taken in by the turn that runs.
        let mut turns = Turns::default();
        turns.prompted();
        turns.taken();
        turns.works();
        turns.prompted();
        turns.taken();
        assert_eq!(turns.idles(), Some(Turn::Prompted));

        // Held until that turn is over.
        turns.prompted();
        turns.taken();
        turns.works();
        turns.prompted();
        assert_eq!(turns.idles(), None);
        assert!(turns.is_open() && turns.can_cancel());
        turns.taken();
        turns.works();
        assert_eq!(turns.idles(), Some(Turn::Prompted));
    }

    #[test]
    fn a_refused_prompt_ends_the_turn_unless_the_agent_works() {
        let mut turns = Turns::default();
        turns.prompted();
        assert_eq!(turns.refused(), Some(Turn::Prompted));
        turns.prompted();
        turns.taken();
        turns.works();
        turns.prompted();
        assert_eq!(turns.refused(), None);
        assert_eq!(turns.idles(), Some(Turn::Prompted));
    }

    #[test]
    fn work_without_a_prompt_is_the_agent_s_own_until_a_prompt_joins_it() {
        let mut turns = Turns::default();
        assert!(turns.works());
        assert_eq!(turns.idles(), Some(Turn::SelfStarted));
        assert!(turns.works());
        turns.prompted();
        assert_eq!(turns.idles(), None);
        turns.taken();
        assert!(!turns.works());
        assert_eq!(turns.idles(), Some(Turn::Prompted));
    }

    #[test]
    fn an_open_turn_with_nothing_to_cancel_can_still_be_left() {
        let mut turns = Turns::default();
        turns.prompted();
        turns.taken();
        assert!(!turns.can_cancel());
        assert_eq!(turns.abandon(), Some(Turn::Prompted));
        assert_eq!(turns.abandon(), None);
    }
}
