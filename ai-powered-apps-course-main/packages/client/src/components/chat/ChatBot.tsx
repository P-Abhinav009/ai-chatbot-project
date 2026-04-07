import axios from 'axios';
import { useEffect, useState } from 'react';
import ChatInput, { type ChatFormData } from './ChatInput';
import ChatMessages, { type Message } from './ChatMessages';
import ChatSidebar from './ChatSidebar';
import TypingIndicator from './TypingIndicator';
import popSound from '@/assets/sounds/pop.mp3';
import notificationSound from '@/assets/sounds/notification.mp3';

const popAudio = new Audio(popSound);
popAudio.volume = 0.2;

const notificationAudio = new Audio(notificationSound);
notificationAudio.volume = 0.2;

type Chat = {
   id: string;
   title: string;
   messages: Message[];
   conversationId: string;
};

type ChatResponse = {
   message: string;
};

type ApiConversation = {
   id: string;
   title: string;
   messages: { content: string; role: 'user' | 'bot' }[];
};

const ChatBot = () => {
   console.log('Rendering ChatBot component');
   const [chats, setChats] = useState<Chat[]>([]);
   const [currentChatId, setCurrentChatId] = useState<string | null>(null);
   const [isBotTyping, setIsBotTyping] = useState(false);
   const [error, setError] = useState('');
   const [inChatSearch, setInChatSearch] = useState('');

   // Load conversations from the server on mount
   useEffect(() => {
      axios.get<ApiConversation[]>('/api/conversations')
         .then(({ data }) => {
            if (data.length > 0) {
               const loaded: Chat[] = data.map((c) => ({
                  id: c.id,
                  title: c.title,
                  conversationId: c.id,
                  messages: c.messages,
               }));
               setChats(loaded);
               setCurrentChatId(loaded[0].id);
            } else {
               createNewChat();
            }
         })
         .catch(() => {
            // API unavailable – fall back to localStorage
            const savedChats = localStorage.getItem('chats');
            if (savedChats) {
               const parsedChats: Chat[] = JSON.parse(savedChats);
               setChats(parsedChats);
               if (parsedChats.length > 0) setCurrentChatId(parsedChats[0].id);
            } else {
               createNewChat();
            }
         });
   }, []);

   function createNewChat(): Chat {
      const newChat: Chat = {
         id: crypto.randomUUID(),
         title: 'New Chat',
         messages: [],
         conversationId: crypto.randomUUID(),
      };
      setChats((prev) => {
         const updated = [newChat, ...prev];
         return updated;
      });
      setCurrentChatId(newChat.id);
      // Persist to server
      axios.post('/api/conversations', { id: newChat.conversationId, title: newChat.title }).catch(() => {});
      return newChat;
   }

   const handleNewChat = () => {
      createNewChat();
   };

   const handleSelectChat = (chatId: string) => {
      setCurrentChatId(chatId);
   };

   const handleDeleteChat = (chatId: string) => {
      const chatToDelete = chats.find((c) => c.id === chatId);
      if (chatToDelete) {
         axios.delete(`/api/conversations/${chatToDelete.conversationId}`).catch(() => {});
      }

      setChats((prev) => {
         const updatedChats = prev.filter((chat) => chat.id !== chatId);

         if (updatedChats.length === 0) {
            const newChat: Chat = {
               id: crypto.randomUUID(),
               title: 'New Chat',
               messages: [],
               conversationId: crypto.randomUUID(),
            };
            axios.post('/api/conversations', { id: newChat.conversationId, title: newChat.title }).catch(() => {});
            setCurrentChatId(newChat.id);
            return [newChat];
         }

         if (currentChatId === chatId) {
            setCurrentChatId(updatedChats[0].id);
         }

         return updatedChats;
      });
   };

   const handleRenameChat = (chatId: string, newTitle: string) => {
      const chat = chats.find((c) => c.id === chatId);
      if (chat) {
         axios.patch(`/api/conversations/${chat.conversationId}`, { title: newTitle }).catch(() => {});
      }
      setChats((prev) =>
         prev.map((c) => (c.id === chatId ? { ...c, title: newTitle } : c))
      );
   };

   const currentChat = chats.find((chat) => chat.id === currentChatId);

   const onSubmit = async ({ prompt }: ChatFormData) => {
      if (!currentChat) return;

      console.log('onSubmit called with prompt:', prompt);
      try {
         const isFirstMessage = currentChat.messages.length === 0;
         const newTitle = isFirstMessage ? prompt.slice(0, 40) + (prompt.length > 40 ? '...' : '') : currentChat.title;

         setChats((prev) =>
            prev.map((chat) =>
               chat.id === currentChatId
                  ? {
                       ...chat,
                       messages: [...chat.messages, { content: prompt, role: 'user' }],
                       title: isFirstMessage ? newTitle : chat.title,
                    }
                  : chat
            )
         );
         setIsBotTyping(true);
         setError('');
         console.log('Playing pop sound');
         popAudio.play();

         const updatedMessages = [...currentChat.messages, { content: prompt, role: 'user' }];
         console.log('Sending request to /api/chat with data:', {
            prompt,
            conversationId: currentChat.conversationId,
            messages: updatedMessages,
         });
         const { data } = await axios.post<ChatResponse>('/api/chat', {
            prompt,
            conversationId: currentChat.conversationId,
            conversationTitle: newTitle,
            messages: updatedMessages,
         });
         console.log('Received response from /api/chat:', data);
         setChats((prev) =>
            prev.map((chat) =>
               chat.id === currentChatId
                  ? { ...chat, messages: [...chat.messages, { content: data.message, role: 'bot' }] }
                  : chat
            )
         );
         console.log('Playing notification sound');
         notificationAudio.play();
      } catch (error) {
         console.error('Error occurred during onSubmit:', error);
         setError('Something went wrong, try again!');
      } finally {
         console.log('Setting isBotTyping to false');
         setIsBotTyping(false);
      }
   };

   return (
      <div className="flex h-full">
         <ChatSidebar
            chats={chats}
            currentChatId={currentChatId}
            onSelectChat={handleSelectChat}
            onNewChat={handleNewChat}
            onDeleteChat={handleDeleteChat}
            onRenameChat={handleRenameChat}
         />
         <div className="flex-1 flex flex-col">
            <div className="p-2 border-b flex items-center gap-2">
               <input
                  type="text"
                  placeholder="Search in chat..."
                  value={inChatSearch}
                  onChange={(e) => setInChatSearch(e.target.value)}
                  className="flex-1 px-2 py-1 text-sm border rounded focus:outline-none focus:ring-1 focus:ring-blue-400"
               />
               {inChatSearch && (
                  <button
                     className="text-xs text-gray-500 hover:text-gray-800"
                     onClick={() => setInChatSearch('')}
                  >
                     Clear
                  </button>
               )}
            </div>
            <div className="flex flex-col flex-1 gap-3 mb-10 overflow-y-auto">
               <ChatMessages messages={currentChat?.messages || []} searchTerm={inChatSearch} />
               {isBotTyping && <TypingIndicator />}
               {error && <p className="text-red-500">{error}</p>}
            </div>
            <ChatInput onSubmit={onSubmit} />
         </div>
      </div>
   );
};

export default ChatBot;
