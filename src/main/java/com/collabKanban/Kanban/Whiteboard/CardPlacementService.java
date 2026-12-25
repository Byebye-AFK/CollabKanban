package com.collabKanban.Kanban.Whiteboard;

import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.AddedTasks;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.Item;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.PlaceCardsReq;
import com.collabKanban.Kanban.Whiteboard.WhiteboardDtos.PlacedCard;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Puts cards that are already on the board onto its whiteboard. A placed card is an ordinary task that points at the
 * card and starts with its title, so taking it off, clearing finished tasks and deleting the card all work as for a
 * pushed task.
 */
@Service
public class CardPlacementService {

    static final int MAX_CARDS_PER_REQUEST = 100;

    private final WhiteboardRepo items;
    private final TaskList taskList;
    private final WhiteboardGate gate;

    public CardPlacementService(WhiteboardRepo items, TaskList taskList, WhiteboardGate gate) {
        this.items = items;
        this.taskList = taskList;
        this.gate = gate;
    }

    /** All of the cards, or none. */
    @Transactional
    public AddedTasks place(Long boardId, PlaceCardsReq req) {
        gate.requireEditor(boardId);
        List<PlacedCard> cards = requireCards(req);
        Set<Long> cardIds = cards.stream().map(PlacedCard::cardId).collect(Collectors.toSet());

        // Under the board lock no one else can put these cards up, or fill the room that is left.
        gate.lockBoard(boardId);
        Map<Long, String> titles = items.lockCards(boardId, cardIds).stream().collect(Collectors.toMap(
                WhiteboardRepo.CardTitle::getCardId, c -> c.getTitle() == null ? "Card" : c.getTitle()));
        // A card on another board answers like one that does not exist.
        if (titles.size() != cardIds.size()) {
            throw CanvasRules.notFound("Card not found");
        }
        if (items.existsByCardIdIn(cardIds)) {
            throw CanvasRules.conflict("That card is already on the whiteboard");
        }
        taskList.requireRoom(boardId, cards.size());

        List<WhiteboardItem> added = newItems(boardId, cards, titles);
        taskList.append(boardId, added);
        List<Long> ids = items.saveAllAndFlush(added).stream().map(WhiteboardItem::getId).toList();
        gate.publishChanged(boardId);
        return new AddedTasks(items.rowsOf(ids).stream().map(Item::of).toList());
    }

    private static List<PlacedCard> requireCards(PlaceCardsReq req) {
        List<PlacedCard> cards = CanvasRules.entries(req == null ? null : req.cards(), MAX_CARDS_PER_REQUEST,
                "Pick at least one card", "Add up to " + MAX_CARDS_PER_REQUEST + " cards at a time");
        Set<Long> seen = new HashSet<>();
        for (PlacedCard card : cards) {
            if (card.cardId() == null || !seen.add(card.cardId())) {
                throw CanvasRules.badRequest("Pick each card once");
            }
            CanvasRules.coordinate(card.x());
            CanvasRules.coordinate(card.y());
        }
        return cards;
    }

    private List<WhiteboardItem> newItems(Long boardId, List<PlacedCard> cards, Map<Long, String> titles) {
        Long author = gate.currentUserId();
        Instant now = Instant.now().truncatedTo(ChronoUnit.MICROS);
        List<WhiteboardItem> result = new ArrayList<>();
        for (PlacedCard card : cards) {
            WhiteboardItem item = new WhiteboardItem();
            item.setBoardId(boardId);
            item.setTaskName(titles.get(card.cardId()));
            item.setCardId(card.cardId());
            item.setX(card.x());
            item.setY(card.y());
            item.setCreatedById(author);
            item.setCreatedAt(now);
            result.add(item);
        }
        return result;
    }
}
