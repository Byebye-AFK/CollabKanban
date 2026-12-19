package com.collabKanban.Kanban.Boards;

import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.Map;

/**
 * Tells everyone viewing a board that its setup changed. Clients refetch the
 * board on any message on its topic, so the payload is only a hint.
 */
@Component
public class BoardChangeBroadcaster {

    private final SimpMessagingTemplate template;

    public BoardChangeBroadcaster(SimpMessagingTemplate template) {
        this.template = template;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void broadcast(BoardChangedEvent event) {
        Object payload = Map.of("change", event.change());
        template.convertAndSend("/topic/board/" + event.boardId(), payload);
    }
}
